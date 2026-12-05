import { createHash } from "node:crypto";
import type { RedisClient } from "../redis/index.js";
import { targetLanguageEnum } from "../db/schema.js";

export type DeepLTargetLang = (typeof targetLanguageEnum.enumValues)[number];

export type DeepLSourceLang = Uppercase<string>;

export interface TranslateInput {
  text: string;
  targetLang: DeepLTargetLang;
  sourceLang?: DeepLSourceLang | undefined;
}

export interface TranslateResult {
  text: string;
  detectedSourceLang: string;
}

export interface TranslationConfig {
  apiKey: string;
  apiUrl?: string | undefined;
  redis?: RedisClient | null | undefined;
  cacheTtlSeconds?: number | undefined;
}

const DEFAULT_CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
const CACHE_PREFIX = "deepl";

const MEMORY_CACHE_MAX_ENTRIES = 4000;

const DEFAULT_BATCH_MAX_API_CALLS = 20;

export interface TextDecoration {
  leading: string;
  trailing: string;
  casing: "upper" | "capitalize" | "none";
}

export function normalizeForCache(text: string): {
  core: string;
  decoration: TextDecoration;
} {
  const leading = text.match(/^[^\p{L}\p{N}]+/u)?.[0] ?? "";
  const afterLeading = text.slice(leading.length);
  const trailing = afterLeading.match(/[^\p{L}\p{N}]+$/u)?.[0] ?? "";
  const middle = afterLeading.slice(0, afterLeading.length - trailing.length);

  const letters = middle.replace(/[^\p{L}]/gu, "");
  const hasCase = letters !== letters.toLowerCase();
  let casing: TextDecoration["casing"] = "none";
  if (hasCase && letters.length > 1 && letters === letters.toUpperCase()) {
    casing = "upper";
  } else if (hasCase && middle[0] === middle[0]!.toUpperCase()) {
    casing = "capitalize";
  }

  const core = middle.replace(/\s+/gu, " ").toLowerCase();
  return { core, decoration: { leading, trailing, casing } };
}

export function sameLanguage(a: string, b: string): boolean {
  const primary = (lang: string) => lang.split("-")[0]!.toUpperCase();
  return primary(a) === primary(b);
}

export function applyDecoration(
  text: string,
  decoration: TextDecoration,
): string {
  let out = text;
  if (decoration.casing === "upper") {
    out = out.toUpperCase();
  } else if (decoration.casing === "capitalize") {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  return decoration.leading + out + decoration.trailing;
}

class LruCache<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly maxEntries: number) {}

  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: string, value: V) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.maxEntries) {
      this.map.delete(this.map.keys().next().value!);
    }
  }
}

export class TranslationService {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly redis: RedisClient | null;
  private readonly cacheTtlSeconds: number;
  private readonly memoryCache = new LruCache<TranslateResult>(
    MEMORY_CACHE_MAX_ENTRIES,
  );

  constructor(config: TranslationConfig) {
    if (!config.apiKey) {
      throw new Error("DEEPL_API_KEY_MISSING");
    }
    this.apiKey = config.apiKey;
    this.apiUrl = (config.apiUrl ?? "https://api-free.deepl.com").replace(
      /\/+$/,
      "",
    );
    this.redis = config.redis ?? null;
    this.cacheTtlSeconds = config.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS;
  }

  static fromEnv(redis: RedisClient | null = null): TranslationService | null {
    const apiKey = process.env.DEEPL_API_KEY;
    if (!apiKey) return null;
    const ttl = Number(process.env.DEEPL_CACHE_TTL_SECONDS);
    return new TranslationService({
      apiKey,
      apiUrl: process.env.DEEPL_API_URL,
      redis,
      cacheTtlSeconds: Number.isFinite(ttl) && ttl > 0 ? ttl : undefined,
    });
  }

  async translate(input: TranslateInput): Promise<TranslateResult> {
    if (input.sourceLang && sameLanguage(input.sourceLang, input.targetLang)) {
      return { text: input.text, detectedSourceLang: input.sourceLang };
    }

    const { core, decoration } = normalizeForCache(input.text);

    if (!core) {
      return {
        text: input.text,
        detectedSourceLang: input.sourceLang ?? "unknown",
      };
    }

    const canonicalInput: TranslateInput = { ...input, text: core };
    const canonical = await this.translateCanonical(canonicalInput);

    return {
      text: applyDecoration(canonical.text, decoration),
      detectedSourceLang: canonical.detectedSourceLang,
    };
  }

  async translateToMany(
    text: string,
    targetLangs: DeepLTargetLang[],
  ): Promise<{
    byLanguage: Map<DeepLTargetLang, string>;
    detectedSourceLang: string | undefined;
  }> {
    const byLanguage = new Map<DeepLTargetLang, string>();
    if (targetLangs.length === 0)
      return { byLanguage, detectedSourceLang: undefined };

    const { core, decoration } = normalizeForCache(text);
    if (!core) return { byLanguage, detectedSourceLang: undefined };

    const langs = [...new Set(targetLangs)];
    const cached = await this.cachedMany(
      langs.map((lang) => this.cacheKey({ text: core, targetLang: lang })),
    );

    let detectedSourceLang: string | undefined;
    const missing: DeepLTargetLang[] = [];
    for (let i = 0; i < langs.length; i++) {
      const hit = cached[i];
      if (hit) {
        byLanguage.set(langs[i]!, applyDecoration(hit.text, decoration));
        detectedSourceLang ??= hit.detectedSourceLang;
      } else {
        missing.push(langs[i]!);
      }
    }

    if (detectedSourceLang === undefined && missing.length > 0) {
      const probeLang = missing.shift()!;
      try {
        const result = await this.callAndCache(core, probeLang);
        detectedSourceLang = result.detectedSourceLang;
        if (!sameLanguage(probeLang, detectedSourceLang)) {
          byLanguage.set(probeLang, applyDecoration(result.text, decoration));
        }
      } catch (err) {
        console.warn(`[Translation] probe failed for ${probeLang}:`, err);
      }
    }

    const remaining = detectedSourceLang
      ? missing.filter((lang) => !sameLanguage(lang, detectedSourceLang!))
      : missing;
    await Promise.all(
      remaining.map(async (lang) => {
        try {
          const result = await this.callAndCache(core, lang);
          byLanguage.set(lang, applyDecoration(result.text, decoration));
        } catch (err) {
          console.warn(`[Translation] failed for ${lang}:`, err);
        }
      }),
    );

    return { byLanguage, detectedSourceLang };
  }

  async translateBatch(
    texts: string[],
    targetLang: DeepLTargetLang,
    opts?: { maxApiCalls?: number },
  ): Promise<Array<string | null>> {
    const maxApiCalls = opts?.maxApiCalls ?? DEFAULT_BATCH_MAX_API_CALLS;
    const normalized = texts.map((text) => normalizeForCache(text));

    const coreToIndex = new Map<string, number>();
    const uniqueCores: string[] = [];
    for (const entry of normalized) {
      if (entry.core && !coreToIndex.has(entry.core)) {
        coreToIndex.set(entry.core, uniqueCores.length);
        uniqueCores.push(entry.core);
      }
    }
    if (uniqueCores.length === 0) return texts.map(() => null);

    const cached = await this.cachedMany(
      uniqueCores.map((core) => this.cacheKey({ text: core, targetLang })),
    );

    const resultByCore = new Map<string, TranslateResult | null>();
    let apiBudget = maxApiCalls;
    const misses: string[] = [];
    for (let i = 0; i < uniqueCores.length; i++) {
      const hit = cached[i];
      if (hit) resultByCore.set(uniqueCores[i]!, hit);
      else misses.push(uniqueCores[i]!);
    }

    await Promise.all(
      misses.map(async (core) => {
        if (apiBudget <= 0) {
          resultByCore.set(core, null);
          return;
        }
        apiBudget--;
        try {
          resultByCore.set(core, await this.callAndCache(core, targetLang));
        } catch (err) {
          console.warn(`[Translation] batch item failed:`, err);
          resultByCore.set(core, null);
        }
      }),
    );

    return normalized.map((entry) => {
      if (!entry.core) return null;
      const result = resultByCore.get(entry.core);
      if (!result) return null;
      if (sameLanguage(targetLang, result.detectedSourceLang)) return null;
      return applyDecoration(result.text, entry.decoration);
    });
  }

  private async translateCanonical(
    input: TranslateInput,
  ): Promise<TranslateResult> {
    const cacheKey = this.cacheKey(input);

    const memHit = this.memoryCache.get(cacheKey);
    if (memHit) return memHit;

    if (this.redis) {
      try {
        const hit = await this.redis.get<TranslateResult>(cacheKey);
        if (hit) {
          this.memoryCache.set(cacheKey, hit);
          return hit;
        }
      } catch {
      }
    }

    const result = await this.callDeepL(input);
    this.writeCache(cacheKey, result);
    return result;
  }

  private async cachedMany(
    keys: string[],
  ): Promise<Array<TranslateResult | null>> {
    const results: Array<TranslateResult | null> = keys.map(
      (key) => this.memoryCache.get(key) ?? null,
    );

    if (!this.redis) return results;
    const missKeys: string[] = [];
    const missSlots: number[] = [];
    for (let i = 0; i < keys.length; i++) {
      if (!results[i]) {
        missKeys.push(keys[i]!);
        missSlots.push(i);
      }
    }
    if (missKeys.length === 0) return results;

    try {
      const hits = await this.redis.mget<Array<TranslateResult | null>>(
        ...missKeys,
      );
      for (let i = 0; i < missKeys.length; i++) {
        const hit = hits[i];
        if (hit) {
          results[missSlots[i]!] = hit;
          this.memoryCache.set(missKeys[i]!, hit);
        }
      }
    } catch {
    }

    return results;
  }

  private async callAndCache(
    core: string,
    targetLang: DeepLTargetLang,
  ): Promise<TranslateResult> {
    const result = await this.callDeepL({ text: core, targetLang });
    this.writeCache(this.cacheKey({ text: core, targetLang }), result);
    return result;
  }

  private writeCache(cacheKey: string, result: TranslateResult) {
    this.memoryCache.set(cacheKey, result);
    if (this.redis) {
      this.redis
        .set(cacheKey, result, { ex: this.cacheTtlSeconds })
        .catch(() => {});
    }
  }

  private async callDeepL(input: TranslateInput): Promise<TranslateResult> {
    const body = new URLSearchParams();
    body.append("text", input.text);
    body.append("target_lang", input.targetLang);
    if (input.sourceLang) {
      body.append("source_lang", input.sourceLang);
    }

    const res = await fetch(`${this.apiUrl}/v2/translate`, {
      method: "POST",
      headers: {
        Authorization: `DeepL-Auth-Key ${this.apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`DEEPL_REQUEST_FAILED_${res.status}: ${detail}`);
    }

    const json = (await res.json()) as {
      translations?: Array<{
        text: string;
        detected_source_language: string;
      }>;
    };

    const first = json.translations?.[0];
    if (!first) {
      throw new Error("DEEPL_EMPTY_RESPONSE");
    }

    return {
      text: first.text,
      detectedSourceLang: first.detected_source_language,
    };
  }

  private cacheKey(input: TranslateInput): string {
    const source = input.sourceLang ?? "auto";
    const hash = createHash("sha256").update(input.text).digest("hex");
    return `${CACHE_PREFIX}:${source}:${input.targetLang}:${hash}`;
  }
}
