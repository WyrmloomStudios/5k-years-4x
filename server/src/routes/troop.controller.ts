import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { troopTypeEnum } from "../db/schema.js";

const trainSchema = z.object({
  troopType: z.enum(troopTypeEnum.enumValues),
  count: z.number().int().min(1).max(10000),
});

export default async function troopRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    try {
      const result = await app.troops.getKingdomTroops(req.player.kingdomId);
      return reply.send({ troops: result });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/queue", async (req, reply) => {
    try {
      const queue = await app.troops.getTrainingQueue(req.player.kingdomId);
      return reply.send({ queue });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/train", async (req, reply) => {
    const parsed = trainSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.troops.trainTroops(
        req.player.kingdomId,
        parsed.data.troopType,
        parsed.data.count,
      );
      return reply.status(201).send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        INVALID_COUNT: 400,
        INVALID_TROOP_TYPE: 400,
        KINGDOM_NOT_FOUND: 404,
        QUEUE_FULL: 409,
        NOT_ENOUGH_FOOD: 402,
        NOT_ENOUGH_WOOD: 402,
        NOT_ENOUGH_STONE: 402,
        NOT_ENOUGH_GOLD: 402,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
