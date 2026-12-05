import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  NPC_VIEWPORT_MAX_WIDTH,
  NPC_VIEWPORT_MAX_HEIGHT,
} from "../config/npc.config.js";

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
      b.maxX - b.minX <= NPC_VIEWPORT_MAX_WIDTH &&
      b.maxY - b.minY <= NPC_VIEWPORT_MAX_HEIGHT,
    { message: "viewport too large" },
  );

export default async function npcRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = viewportSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const npcs = await app.npcs.getNpcsInBounds(parsed.data);
      return reply.send({ npcs });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/regions", async (_req, reply) => {
    try {
      const regions = await app.npcs.getAllSpawnRegions();
      return reply.send({ regions });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
