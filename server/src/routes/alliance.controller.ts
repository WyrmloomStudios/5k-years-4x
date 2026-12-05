import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  allianceJoinTypeEnum,
  allianceRankEnum,
  targetLanguageEnum,
} from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import { getRankDefinition } from "../db/seeds/alliance-ranks.seed.js";

const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} '\-_.]*$/u;
const TAG_PATTERN = /^[A-Za-z0-9]+$/;
const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !/[<>]/.test(value), { message: "no angle brackets" });

const createSchema = z.object({
  name: z.string().trim().min(3).max(24).regex(NAME_PATTERN),
  tag: z.string().trim().min(2).max(5).regex(TAG_PATTERN),
  description: plainText(200).pipe(z.string().min(1)),
  language: z.enum(targetLanguageEnum.enumValues),
  joinType: z.enum(allianceJoinTypeEnum.enumValues),
});

const joinParamsSchema = z.object({
  allianceId: z.string().uuid(),
});

const inviteSchema = z.object({
  username: z.string().trim().min(1).max(32).regex(/^[^\s]+$/),
});

const requestParamsSchema = z.object({
  requestId: z.string().uuid(),
});

const respondSchema = z.object({
  accept: z.boolean(),
});

const memberParamsSchema = z.object({
  playerId: z.string().uuid(),
});

const listQuerySchema = z.object({
  query: z.string().trim().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const applySchema = z.object({
  message: plainText(200).optional(),
});

const requestsQuerySchema = z.object({
  kind: z.enum(["application", "invite"]).default("application"),
});

const rankSchema = z.object({
  rank: z.enum(allianceRankEnum.enumValues),
});

const clientErrors: Record<string, number> = {
  ALREADY_IN_ALLIANCE: 409,
  TAG_TAKEN: 409,
  NAME_TAKEN: 409,
  ALLIANCE_TAKEN: 409,
  OFFICE_TAKEN: 409,
  REQUEST_PENDING: 409,
  TOO_MANY_APPLICATIONS: 409,
  TOO_MANY_INVITES: 409,
  TARGET_ALREADY_IN_ALLIANCE: 409,
  ALLIANCE_IS_OPEN: 409,
  LEADER_MUST_TRANSFER: 409,
  CANNOT_KICK_SELF: 409,
  CANNOT_CHANGE_OWN_RANK: 409,
  MEMBER_CHANGED: 409,
  NOT_LEADER: 403,
  TARGET_NOT_IN_ALLIANCE: 404,
  ALLIANCE_NOT_FOUND: 404,
  PLAYER_NOT_FOUND: 404,
  REQUEST_NOT_FOUND: 404,
  NOT_IN_ALLIANCE: 403,
  INSUFFICIENT_RANK: 403,
  NOT_REQUEST_OWNER: 403,
  INVITE_REQUIRED: 403,
  APPLICATION_REQUIRED: 403,
};

function handleError(app: FastifyInstance, reply: any, err: any) {
  const status = clientErrors[err.message];
  if (status) return reply.status(status).send({ error: err.message });
  app.log.error(err);
  return reply.status(500).send({ error: "Internal server error" });
}

export default async function allianceRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const alliances = await app.alliances.listAlliances(parsed.data);
      return reply.send({ alliances });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/:allianceId/applications", async (req, reply) => {
    const params = joinParamsSchema.safeParse(req.params);
    const body = applySchema.safeParse(req.body ?? {});
    if (!params.success || !body.success) {
      const error = params.success ? body.error : params.error;
      return reply.status(400).send({ error: error!.flatten() });
    }

    try {
      await app.alliances.applyToAlliance({
        playerId: req.player.playerId,
        allianceId: params.data.allianceId,
        message: body.data.message ?? "",
      });
      return reply.status(201).send({ ok: true });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/requests", async (req, reply) => {
    const parsed = requestsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const membership = await app.alliances.membershipOf(req.player.playerId);
      if (!membership) throw new Error("NOT_IN_ALLIANCE");
      if (!getRankDefinition(membership.rank).canInvite) {
        throw new Error("INSUFFICIENT_RANK");
      }
      const requests = await app.alliances.listRequests(
        membership.allianceId,
        parsed.data.kind,
      );
      return reply.send({ requests });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.patch("/members/:playerId/rank", async (req, reply) => {
    const params = memberParamsSchema.safeParse(req.params);
    const body = rankSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      const error = params.success ? body.error : params.error;
      return reply.status(400).send({ error: error!.flatten() });
    }

    try {
      const member = await app.alliances.setMemberRank({
        actorPlayerId: req.player.playerId,
        targetPlayerId: params.data.playerId,
        rank: body.data.rank,
      });
      return reply.send({ member });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.delete("/mine", async (req, reply) => {
    try {
      const disbanded = await app.alliances.disbandAlliance({
        actorPlayerId: req.player.playerId,
      });
      for (const playerId of disbanded.memberPlayerIds) {
        roomRegistry.setSessionAlliance(playerId, null);
      }
      roomRegistry.clearAllianceSessions(disbanded.allianceId);
      return reply.send({ disbanded });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/", async (req, reply) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const alliance = await app.alliances.createAlliance({
        leaderPlayerId: req.player.playerId,
        ...parsed.data,
      });

      roomRegistry.setSessionAlliance(req.player.playerId, alliance.id);

      return reply.status(201).send({ alliance });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/:allianceId/members", async (req, reply) => {
    const parsed = joinParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const alliance = await app.alliances.joinAlliance({
        playerId: req.player.playerId,
        allianceId: parsed.data.allianceId,
      });

      roomRegistry.setSessionAlliance(req.player.playerId, alliance.id);

      return reply.status(201).send({ alliance });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/invites", async (req, reply) => {
    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      await app.alliances.invitePlayerByUsername({
        actorPlayerId: req.player.playerId,
        username: parsed.data.username,
      });

      return reply.status(201).send({ ok: true });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/:allianceId/members", async (req, reply) => {
    const parsed = joinParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const membership = await app.alliances.membershipOf(req.player.playerId);
      if (!membership || membership.allianceId !== parsed.data.allianceId) {
        throw new Error("NOT_IN_ALLIANCE");
      }
      const members = await app.alliances.listMembers(parsed.data.allianceId);
      return reply.send({ members });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/invites", async (req, reply) => {
    try {
      const invites = await app.alliances.listInvitesForPlayer(
        req.player.playerId,
      );
      return reply.send({ invites });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/requests/:requestId/respond", async (req, reply) => {
    const params = requestParamsSchema.safeParse(req.params);
    const body = respondSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      const error = params.success ? body.error : params.error;
      return reply.status(400).send({ error: error!.flatten() });
    }

    try {
      const result = await app.alliances.respondToRequest({
        actorPlayerId: req.player.playerId,
        requestId: params.data.requestId,
        accept: body.data.accept,
      });

      if (result.accepted) {
        roomRegistry.setSessionAlliance(result.playerId, result.allianceId);
      }

      const alliance = await app.alliances.getAllianceForPlayer(
        req.player.playerId,
      );

      return reply.send({ alliance });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.delete("/members/me", async (req, reply) => {
    try {
      const removed = await app.alliances.leaveAlliance({
        playerId: req.player.playerId,
      });

      roomRegistry.setSessionAlliance(req.player.playerId, null);

      return reply.send({ removed });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.delete("/members/:playerId", async (req, reply) => {
    const parsed = memberParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const removed = await app.alliances.kickMember({
        actorPlayerId: req.player.playerId,
        targetPlayerId: parsed.data.playerId,
      });

      roomRegistry.setSessionAlliance(removed.playerId, null);

      return reply.send({ removed });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/mine", async (req, reply) => {
    try {
      const alliance = await app.alliances.getAllianceForPlayer(
        req.player.playerId,
      );
      return reply.send({ alliance });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });
}
