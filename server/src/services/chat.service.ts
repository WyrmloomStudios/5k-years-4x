import { and, desc, eq, or } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  Message,
  allianceMembers,
  alliances,
  players,
  messageChannelEnum,
} from "../db/schema.js";
import {
  sameLanguage,
  type DeepLTargetLang,
  type TranslationService,
} from "./translation.service.js";

export type MessageChannel = (typeof messageChannelEnum.enumValues)[number];

const CHAT_COOLDOWN_MS = 1000;
const COOLDOWN_PRUNE_SIZE = 10_000;

export class ChatRateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super("RATE_LIMITED");
  }
}

export interface SendMessageInput {
  senderId: string;
  channel: MessageChannel;
  content: string;
  sentToId?: string | undefined;
  sentToAllianceId?: string | undefined;
  replyToId?: string | undefined;
  ipHash?: string | undefined;
  senderUsername?: string | undefined;
  senderAllianceId?: string | null | undefined;
  senderAllianceTag?: string | null | undefined;
}

export class ChatService {
  private readonly cooldowns = new Map<string, number>();

  constructor(private readonly db: DB) {}

  async sendMessage(input: SendMessageInput) {
    if (input.channel === "player" && !input.sentToId) {
      throw new Error("RECIPIENT_REQUIRED");
    }
    if (input.channel === "alliance" && !input.sentToAllianceId) {
      throw new Error("ALLIANCE_REQUIRED");
    }
    if (input.channel === "group") {
      throw new Error("GROUP_NOT_IMPLEMENTED");
    }

    this.checkCooldown(input.senderId, input.channel);

    if (input.channel === "alliance") {
      const allianceId =
        input.senderAllianceId !== undefined
          ? input.senderAllianceId
          : await this.allianceIdOf(input.senderId);
      if (allianceId !== input.sentToAllianceId) {
        throw new Error("NOT_IN_ALLIANCE");
      }
    }

    const [inserted] = await this.db
      .insert(Message)
      .values({
        senderId: input.senderId,
        sentToChannel: input.channel,
        sentToId: input.sentToId ?? null,
        sentToAllianceId:
          input.channel === "alliance" ? (input.sentToAllianceId ?? null) : null,
        content: input.content,
        replyToId: input.replyToId ?? null,
        ipHash: input.ipHash ?? null,
      })
      .returning();
    if (!inserted) throw new Error("INSERT_FAILED");

    let senderUsername = input.senderUsername;
    let senderAllianceTag = input.senderAllianceTag;
    if (senderUsername === undefined || senderAllianceTag === undefined) {
      const [sender] = await this.db
        .select({ username: players.username, allianceTag: alliances.tag })
        .from(players)
        .leftJoin(allianceMembers, eq(allianceMembers.playerId, players.id))
        .leftJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
        .where(eq(players.id, inserted.senderId))
        .limit(1);
      senderUsername ??= sender?.username ?? "";
      senderAllianceTag ??= sender?.allianceTag ?? null;
    }

    return {
      id: inserted.id,
      senderId: inserted.senderId,
      senderUsername,
      senderAllianceTag: senderAllianceTag ?? null,
      channel: inserted.sentToChannel,
      sentToId: inserted.sentToId,
      sentToAllianceId: inserted.sentToAllianceId,
      content: inserted.content,
      replyToId: inserted.replyToId,
      isSystemMessage: inserted.isSystemMessage,
      createdAt: inserted.createdAt,
    };
  }

  async getRecentMessages(args: {
    channel: MessageChannel;
    allianceId?: string | undefined;
    playerA?: string | undefined;
    playerB?: string | undefined;
    limit?: number | undefined;
  }) {
    const limit = Math.min(args.limit ?? 50, 200);

    const baseWhere = eq(Message.sentToChannel, args.channel);

    let scopeWhere;
    if (args.channel === "alliance") {
      if (!args.allianceId) throw new Error("ALLIANCE_REQUIRED");
      scopeWhere = eq(Message.sentToAllianceId, args.allianceId);
    } else if (args.channel === "player") {
      if (!args.playerA || !args.playerB)
        throw new Error("PARTICIPANTS_REQUIRED");
      scopeWhere = or(
        and(
          eq(Message.senderId, args.playerA),
          eq(Message.sentToId, args.playerB),
        ),
        and(
          eq(Message.senderId, args.playerB),
          eq(Message.sentToId, args.playerA),
        ),
      );
    }

    const rows = await this.db
      .select({
        id: Message.id,
        senderId: Message.senderId,
        senderUsername: players.username,
        senderAllianceTag: alliances.tag,
        channel: Message.sentToChannel,
        sentToId: Message.sentToId,
        sentToAllianceId: Message.sentToAllianceId,
        content: Message.content,
        sourceLang: Message.sourceLang,
        replyToId: Message.replyToId,
        isSystemMessage: Message.isSystemMessage,
        createdAt: Message.createdAt,
      })
      .from(Message)
      .innerJoin(players, eq(Message.senderId, players.id))
      .leftJoin(allianceMembers, eq(allianceMembers.playerId, players.id))
      .leftJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
      .where(scopeWhere ? and(baseWhere, scopeWhere) : baseWhere)
      .orderBy(desc(Message.createdAt))
      .limit(limit);

    return rows.reverse();
  }

  async recordDetectedSourceLang(messageId: string, sourceLang: string) {
    await this.db
      .update(Message)
      .set({ sourceLang: sourceLang.slice(0, 8) })
      .where(eq(Message.id, messageId));
  }

  async preferredLanguageOf(playerId: string): Promise<DeepLTargetLang | null> {
    const [row] = await this.db
      .select({ preferredLanguage: players.preferredLanguage })
      .from(players)
      .where(eq(players.id, playerId))
      .limit(1);
    return (row?.preferredLanguage as DeepLTargetLang | undefined) ?? null;
  }

  async allianceIdOf(playerId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ allianceId: allianceMembers.allianceId })
      .from(allianceMembers)
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);
    return row?.allianceId ?? null;
  }

  private checkCooldown(playerId: string, channel: MessageChannel) {
    const key = `${playerId}:${channel}`;
    const now = Date.now();
    const lastSentAt = this.cooldowns.get(key) ?? 0;
    if (now - lastSentAt < CHAT_COOLDOWN_MS) {
      throw new ChatRateLimitError(CHAT_COOLDOWN_MS - (now - lastSentAt));
    }

    if (this.cooldowns.size >= COOLDOWN_PRUNE_SIZE) {
      for (const [cooldownKey, sentAt] of this.cooldowns) {
        if (now - sentAt >= CHAT_COOLDOWN_MS)
          this.cooldowns.delete(cooldownKey);
      }
    }
    this.cooldowns.set(key, now);
  }
}

export type ChatMessage = Awaited<ReturnType<ChatService["sendMessage"]>>;

export async function translateChatHistory<
  T extends {
    content: string;
    sourceLang?: string | null;
    isSystemMessage: boolean;
  },
>(
  messages: T[],
  targetLang: DeepLTargetLang,
  translation: TranslationService | null,
): Promise<T[]> {
  if (!translation || messages.length === 0) return messages;

  const slots: number[] = [];
  const texts: string[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.isSystemMessage) continue;
    if (message.sourceLang && sameLanguage(message.sourceLang, targetLang))
      continue;
    slots.push(i);
    texts.push(message.content);
  }
  if (texts.length === 0) return messages;

  const translated = await translation.translateBatch(texts, targetLang);
  const out = [...messages];
  for (let i = 0; i < slots.length; i++) {
    const text = translated[i];
    if (text) out[slots[i]!] = { ...out[slots[i]!]!, content: text };
  }
  return out;
}
