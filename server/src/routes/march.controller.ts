import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MarchService } from "../services/march.service.js";
import { marches } from "../db/schema.js";
import { MARCH_EMOTES } from "../config/emote.config.js";

const MAX_PATH_POINTS = 100;
const MAX_TROOP_ENTRIES = 32;

const finiteNumber = z.number().finite();

const sendMarchSchema = z
  .object({
    endX: finiteNumber,
    endY: finiteNumber,
    targetKingdomId: z.string().uuid().nullish(),
    targetNpcId: z.string().uuid().nullish(),
    targetMarchId: z.string().uuid().nullish(),
    targetNodeId: z.string().uuid().nullish(),
    targetAllianceBuildingId: z.string().uuid().nullish(),
    commanderId: z.string().uuid(),
    lieutenantId: z.string().uuid().nullish(),
    pathPoints: z
      .array(z.object({ x: finiteNumber, y: finiteNumber }))
      .max(MAX_PATH_POINTS)
      .nullish(),
    troops: z
      .record(z.string().uuid(), z.number().int().positive())
      .default({})
      .refine((troops) => Object.keys(troops).length <= MAX_TROOP_ENTRIES, {
        message: `At most ${MAX_TROOP_ENTRIES} troop types per march`,
      }),
  })
  .refine(
    (body) => {
      const targetCount = [
        body.targetKingdomId,
        body.targetNpcId,
        body.targetMarchId,
        body.targetNodeId,
        body.targetAllianceBuildingId,
      ].filter(Boolean).length;
      return targetCount <= 1;
    },
    {
      message:
        "Provide at most one of targetKingdomId, targetNpcId, targetMarchId, targetNodeId, targetAllianceBuildingId",
    },
  );

const moveMarchSchema = z.object({
  endX: finiteNumber,
  endY: finiteNumber,
  targetKingdomId: z.string().uuid().nullish(),
  targetNodeId: z.string().uuid().nullish(),
  pathPoints: z
    .array(z.object({ x: finiteNumber, y: finiteNumber }))
    .max(MAX_PATH_POINTS)
    .nullish(),
});

const marchIdParamsSchema = z.object({
  id: z.string().uuid(),
});

const marchStanceSchema = z.object({
  stance: z.enum(["normal", "blockade"]),
});

const marchEmoteSchema = z.object({
  emote: z.enum(MARCH_EMOTES),
});

const marchFormationSchema = z.object({
  formation: z.string().min(1).max(32),
  facing: z.number().finite().nullish(),
});

const followMarchSchema = z
  .object({
    targetMarchId: z.string().uuid().nullish(),
    targetNpcId: z.string().uuid().nullish(),
  })
  .refine((body) => Boolean(body.targetMarchId) !== Boolean(body.targetNpcId), {
    message: "Provide exactly one of targetMarchId or targetNpcId",
  });

export default async function marchRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    try {
      const result = await app.marches.getActiveMarches(req.player.kingdomId);
      return reply.send({ marches: result });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/send", async (req, reply) => {
    const parsed = sendMarchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.marches.sendMarch({
        kingdomId: req.player.kingdomId,
        endX: parsed.data.endX,
        endY: parsed.data.endY,
        targetKingdomId: parsed.data.targetKingdomId ?? undefined,
        targetNpcId: parsed.data.targetNpcId ?? undefined,
        targetMarchId: parsed.data.targetMarchId ?? undefined,
        targetNodeId: parsed.data.targetNodeId ?? undefined,
        targetAllianceBuildingId:
          parsed.data.targetAllianceBuildingId ?? undefined,
        commanderId: parsed.data.commanderId,
        lieutenantId: parsed.data.lieutenantId ?? undefined,
        pathPoints: parsed.data.pathPoints ?? undefined,
        troops: parsed.data.troops,
      });
      return reply.status(201).send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        NO_TROOPS_SELECTED: 400,
        NO_COMMANDER: 400,
        INVALID_COMMANDER: 400,
        COMMANDER_NOT_OWNED: 403,
        COMMANDER_BUSY: 409,
        TOO_CLOSE: 400,
        KINGDOM_NOT_FOUND: 404,
        NPC_NOT_FOUND: 404,
        TARGET_NOT_FOUND: 404,
        INVALID_TARGET: 400,
        TARGET_GONE: 410,
        NODE_OCCUPIED: 409,
        BUILDING_REQUIRED: 403,
        NOT_ENOUGH_TROOPS: 402,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/recall", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }

    try {
      const result = await app.marches.recallMarch({
        kingdomId: req.player.kingdomId,
        marchId: params.data.id,
        playerId: req.player.playerId,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/emote", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    const body = marchEmoteSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }
    try {
      const result = await app.marches.sendMarchEmote({
        marchId: params.data.id,
        kingdomId: req.player.kingdomId,
        playerId: req.player.playerId,
        emote: body.data.emote,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
        EMOTE_COOLDOWN: 429,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/formation", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    const body = marchFormationSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }
    try {
      const result = await app.marches.setMarchFormation({
        marchId: params.data.id,
        kingdomId: req.player.kingdomId,
        playerId: req.player.playerId,
        formation: body.data.formation,
        facing: body.data.facing ?? null,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
        MARCH_MOVING: 409,
        UNKNOWN_FORMATION: 400,
        FORMATION_NOT_AVAILABLE: 422,
        FORMATION_BUSY: 409,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/stance", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }

    const body = marchStanceSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    try {
      const result = await app.marches.setMarchStance({
        marchId: params.data.id,
        kingdomId: req.player.kingdomId,
        playerId: req.player.playerId,
        stance: body.data.stance,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/follow", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }

    const body = followMarchSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    try {
      const result = await app.marches.followMarch({
        marchId: params.data.id,
        kingdomId: req.player.kingdomId,
        playerId: req.player.playerId,
        targetMarchId: body.data.targetMarchId ?? null,
        targetNpcId: body.data.targetNpcId ?? null,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        TARGET_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
        INVALID_TARGET: 400,
        TARGET_GONE: 410,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/:id/move", async (req, reply) => {
    const params = marchIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }

    const body = moveMarchSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    try {
      const result = await app.marches.moveMarch({
        marchId: params.data.id,
        kingdomId: req.player.kingdomId,
        playerId: req.player.playerId,
        endX: body.data.endX,
        endY: body.data.endY,
        targetKingdomId: body.data.targetKingdomId ?? undefined,
        targetNodeId: body.data.targetNodeId ?? undefined,
        pathPoints: body.data.pathPoints ?? undefined,
      });
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        MARCH_NOT_FOUND: 404,
        NOT_OWNER: 403,
        INVALID_STATUS: 409,
        TOO_CLOSE: 400,
        TARGET_NOT_FOUND: 404,
        TARGET_GONE: 409,
        NODE_OCCUPIED: 409,
        BUILDING_REQUIRED: 403,
      };
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
