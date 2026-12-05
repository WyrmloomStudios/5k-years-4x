import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { BATTLEFIELD_CONFIG } from "../config/battlefield.config.js";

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
      b.maxX - b.minX <= BATTLEFIELD_CONFIG.VIEWPORT_MAX_WIDTH &&
      b.maxY - b.minY <= BATTLEFIELD_CONFIG.VIEWPORT_MAX_HEIGHT,
    { message: "viewport too large" },
  );

export default async function battlefieldRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = viewportSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    try {
      const cells = await app.battlefields.getInBounds(parsed.data);
      return reply.send({ cellSize: BATTLEFIELD_CONFIG.CELL_SIZE, cells });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
