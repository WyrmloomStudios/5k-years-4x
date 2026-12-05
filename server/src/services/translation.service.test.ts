import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TranslationService,
  applyDecoration,
  normalizeForCache,
  sameLanguage,
} from "./translation.service.js";

function stubDeepL() {
  const fetchMock = vi.fn(async (_url: unknown, init: any) => {
    const params = new URLSearchParams(String(init.body));
    const text = params.get("text")!;
    const target = params.get("target_lang")!;
    return {
      ok: true,
      json: async () => ({
        translations: [
          {
            text: `${target}:${text}`,
            detected_source_language: text.includes("bonjour") ? "FR" : "EN",
          },
        ],
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function service() {
  return new TranslationService({ apiKey: "test-key", redis: null });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("normalizeForCache / applyDecoration", () => {
  it("splits decoration off and restores it", () => {
    const { core, decoration } = normalizeForCache("  Hello  world!! ");
    expect(core).toBe("hello world");
    expect(applyDecoration("bonjour le monde", decoration)).toBe(
      "  Bonjour le monde!! ",
    );
  });
});

describe("sameLanguage", () => {
  it("compares primary tags only", () => {
    expect(sameLanguage("EN-US", "en")).toBe(true);
    expect(sameLanguage("EN-US", "ES")).toBe(false);
  });
});

describe("translateToMany", () => {
  it("spends one probe call and skips source-language targets", async () => {
    const fetchMock = stubDeepL();
    const svc = service();

    const { byLanguage, detectedSourceLang } = await svc.translateToMany(
      "hello",
      ["ES", "EN-US"],
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(detectedSourceLang).toBe("EN");
    expect(byLanguage.get("ES")).toBe("ES:hello");
    expect(byLanguage.has("EN-US")).toBe(false);
  });

  it("serves repeats from the in-memory cache with zero API calls", async () => {
    const fetchMock = stubDeepL();
    const svc = service();

    await svc.translateToMany("hello", ["ES"]);
    const again = await svc.translateToMany("HELLO!!", ["ES"]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(again.byLanguage.get("ES")).toBe("ES:HELLO!!");
  });
});

describe("translateBatch", () => {
  it("dedupes canonical forms and nulls same-language texts", async () => {
    const fetchMock = stubDeepL();
    const svc = service();

    const out = await svc.translateBatch(
      ["bonjour", "Bonjour!", "gg"],
      "EN-US",
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(out[0]).toBe("EN-US:bonjour");
    expect(out[1]).toBe("EN-US:bonjour!");
    expect(out[2]).toBeNull();
  });

  it("stops calling the API once maxApiCalls is spent", async () => {
    const fetchMock = stubDeepL();
    const svc = service();

    const out = await svc.translateBatch(["bonjour un", "bonjour deux"], "ES", {
      maxApiCalls: 1,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out.filter((translated) => translated !== null)).toHaveLength(1);
  });
});
