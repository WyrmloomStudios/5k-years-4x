import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  KINGDOM_VIEWPORT_MAX_WIDTH,
  KINGDOM_VIEWPORT_MAX_HEIGHT,
} from "../config/kingdom.config.js";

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
      b.maxX - b.minX <= KINGDOM_VIEWPORT_MAX_WIDTH &&
      b.maxY - b.minY <= KINGDOM_VIEWPORT_MAX_HEIGHT,
    { message: "viewport too large" },
  );

export default async function kingdomsRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = viewportSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const kingdoms = await app.kingdoms.getKingdoms({
        bounds: parsed.data,
        alwaysIncludePlayerId: req.player.playerId,
      });
      return reply.send({ kingdoms });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
