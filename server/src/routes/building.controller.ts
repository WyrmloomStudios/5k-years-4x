import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  buildBuildingConfig,
  getBuildingTypeConfig,
} from "../config/building-config.dto.js";
import { BUILDING_DEFINITIONS } from "../config/building.config.js";

const buildingTypeSchema = z.enum(
  Object.keys(BUILDING_DEFINITIONS) as [string, ...string[]],
);

const constructSchema = z.object({
  type: buildingTypeSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  rotationStep: z.number().int().min(0).max(3).default(0),
});

const upgradeSchema = z.object({
  buildingId: z.string().uuid(),
});

const moveSchema = z.object({
  buildingId: z.string().uuid(),
  x: z.number().finite(),
  z: z.number().finite(),
  rotationStep: z.number().int().min(0).max(3).default(0),
});

const demolishSchema = z.object({
  buildingId: z.string().uuid(),
});

const clientErrors: Record<string, number> = {
  KINGDOM_NOT_FOUND: 404,
  BUILDING_NOT_FOUND: 404,
  INVALID_BUILDING_TYPE: 400,
  OUT_OF_BOUNDS: 400,
  OVERLAPS_EXISTING: 409,
  REQUIREMENTS_NOT_MET: 412,
  BUILDING_LIMIT_REACHED: 409,
  ALREADY_UPGRADING: 409,
  MAX_LEVEL: 409,
  CANNOT_DEMOLISH: 409,
  NO_UPGRADE_CONFIG: 400,
  NOT_ENOUGH_FOOD: 402,
  NOT_ENOUGH_WOOD: 402,
  NOT_ENOUGH_STONE: 402,
  NOT_ENOUGH_GOLD: 402,
  NOT_ENOUGH_RESOURCES: 402,
};

export default async function buildingRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const buildings = await app.buildings.getBuildings(req.player.kingdomId);
    return reply.send(buildings);
  });

  app.get("/config", async (_req, reply) => {
    return reply.send(buildBuildingConfig());
  });

  app.get<{ Params: { type: string } }>("/config/:type", async (req, reply) => {
    const config = getBuildingTypeConfig(req.params.type);
    if (!config) {
      return reply.status(404).send({ error: "INVALID_BUILDING_TYPE" });
    }
    return reply.send(config);
  });

  app.post("/construct", async (req, reply) => {
    const parsed = constructSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.buildings.placeBuilding(
        req.player.kingdomId,
        parsed.data.type,
        parsed.data.x,
        parsed.data.z,
        parsed.data.rotationStep,
      );
      return reply.send(result);
    } catch (err: any) {
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/move", async (req, reply) => {
    const parsed = moveSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.buildings.moveBuilding(
        req.player.kingdomId,
        parsed.data.buildingId,
        parsed.data.x,
        parsed.data.z,
        parsed.data.rotationStep,
      );
      return reply.send(result);
    } catch (err: any) {
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/demolish", async (req, reply) => {
    const parsed = demolishSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.buildings.demolishBuilding(
        req.player.kingdomId,
        parsed.data.buildingId,
      );
      return reply.send(result);
    } catch (err: any) {
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/upgrade", async (req, reply) => {
    const parsed = upgradeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.buildings.startUpgrade(
        req.player.kingdomId,
        parsed.data.buildingId,
      );
      return reply.send(result);
    } catch (err: any) {
      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
