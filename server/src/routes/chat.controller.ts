import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { messageChannelEnum } from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  ChatRateLimitError,
  translateChatHistory,
} from "../services/chat.service.js";

const sendSchema = z.object({
  channel: z.enum(messageChannelEnum.enumValues),
  content: z.string().min(1).max(500),
  sentToId: z.string().uuid().optional(),
  sentToAllianceId: z.string().uuid().optional(),
  replyToId: z.string().uuid().optional(),
});

const recentQuerySchema = z.object({
  channel: z.enum(messageChannelEnum.enumValues),
  allianceId: z.string().uuid().optional(),
  withPlayerId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export default async function chatRoutes(app: FastifyInstance) {
  app.post("/", async (req, reply) => {
    const parsed = sendSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const message = await app.chat.sendMessage({
        senderId: req.player.playerId,
        channel: parsed.data.channel,
        content: parsed.data.content,
        sentToId: parsed.data.sentToId,
        sentToAllianceId: parsed.data.sentToAllianceId,
        replyToId: parsed.data.replyToId,
      });

      roomRegistry.broadcastChatMessage(message);

      return reply.status(201).send({ message });
    } catch (err: any) {
      if (err instanceof ChatRateLimitError) {
        return reply
          .status(429)
          .send({ error: "RATE_LIMITED", retryAfterMs: err.retryAfterMs });
      }
      const clientErrors: Record<string, number> = {
        RECIPIENT_REQUIRED: 400,
        ALLIANCE_REQUIRED: 400,
        NOT_IN_ALLIANCE: 403,
        GROUP_NOT_IMPLEMENTED: 501,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/", async (req, reply) => {
    const parsed = recentQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      if (parsed.data.channel === "alliance" && parsed.data.allianceId) {
        const own = await app.chat.allianceIdOf(req.player.playerId);
        if (own !== parsed.data.allianceId) {
          return reply.status(403).send({ error: "NOT_IN_ALLIANCE" });
        }
      }

      let messages = await app.chat.getRecentMessages({
        channel: parsed.data.channel,
        allianceId: parsed.data.allianceId,
        playerA:
          parsed.data.channel === "player" ? req.player.playerId : undefined,
        playerB:
          parsed.data.channel === "player"
            ? parsed.data.withPlayerId
            : undefined,
        limit: parsed.data.limit,
      });

      if (app.translation && messages.length > 0) {
        const language = await app.chat.preferredLanguageOf(
          req.player.playerId,
        );
        if (language) {
          messages = await translateChatHistory(
            messages,
            language,
            app.translation,
          );
        }
      }

      return reply.send({ messages });
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        ALLIANCE_REQUIRED: 400,
        PARTICIPANTS_REQUIRED: 400,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
