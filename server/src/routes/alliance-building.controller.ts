import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { allianceBuildingTypeEnum } from "../db/schema.js";
import {
  NODE_VIEWPORT_MAX_HEIGHT,
  NODE_VIEWPORT_MAX_WIDTH,
} from "../nodes/node-kind.js";

const viewportSchema = z
  .object({
    minX: z.coerce.number().int(),
    minY: z.coerce.number().int(),
    maxX: z.coerce.number().int(),
    maxY: z.coerce.number().int(),
  })
  .refine((b) => b.maxX >= b.minX && b.maxY >= b.minY, {
    message: "max must be >= min",
  })
  .refine(
    (b) =>
      b.maxX - b.minX <= NODE_VIEWPORT_MAX_WIDTH &&
      b.maxY - b.minY <= NODE_VIEWPORT_MAX_HEIGHT,
    { message: "viewport too large" },
  );

const placeSchema = z.object({
  type: z.enum(allianceBuildingTypeEnum.enumValues).default("flag"),
  mapX: z.number().int(),
  mapY: z.number().int(),
});

const idParamsSchema = z.object({ id: z.string().uuid() });

const clientErrors: Record<string, number> = {
  NOT_IN_ALLIANCE: 403,
  INSUFFICIENT_RANK: 403,
  BUILDING_LIMIT_REACHED: 409,
  TOO_MANY_CONSTRUCTING: 409,
  TOO_CLOSE: 409,
  NOT_CONNECTED: 409,
  INSIDE_TERRITORY: 409,
  POSITION_TAKEN: 409,
  NOT_FOUND: 404,
  NOT_YOUR_BUILDING: 403,
};

export default async function allianceBuildingRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = viewportSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    try {
      const buildings = await app.allianceBuildings.getInBounds(parsed.data);
      return reply.send({ buildings });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/", async (req, reply) => {
    const parsed = placeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    try {
      const building = await app.allianceBuildings.place({
        playerId: req.player.playerId,
        type: parsed.data.type,
        mapX: parsed.data.mapX,
        mapY: parsed.data.mapY,
      });
      return reply.status(201).send({ building });
    } catch (err: any) {
      const status = clientErrors[err?.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/mine", async (req, reply) => {
    try {
      const buildings = await app.allianceBuildings.listForPlayer(
        req.player.playerId,
      );
      return reply.send({ buildings });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/config", async (_req, reply) => {
    return reply.send(app.allianceBuildings.placementRules());
  });

  app.delete("/:id", async (req, reply) => {
    const params = idParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    try {
      await app.allianceBuildings.demolish({
        playerId: req.player.playerId,
        buildingId: params.data.id,
      });
      return reply.send({ ok: true });
    } catch (err: any) {
      const status = clientErrors[err?.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/:id", async (req, reply) => {
    const params = idParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    try {
      const detail = await app.allianceBuildings.getDetail(params.data.id);
      if (!detail) return reply.status(404).send({ error: "NOT_FOUND" });
      return reply.send(detail);
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
