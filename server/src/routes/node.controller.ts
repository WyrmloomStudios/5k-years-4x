import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { nodeCategoryEnum } from "../db/schema.js";
import {
  NODE_VIEWPORT_MAX_WIDTH,
  NODE_VIEWPORT_MAX_HEIGHT,
  type NodeCategory,
} from "../nodes/node-kind.js";

const categorySchema = z
  .enum(
    nodeCategoryEnum.enumValues as unknown as [NodeCategory, ...NodeCategory[]],
  )
  .optional();

const viewportSchema = z
  .object({
    minX: z.coerce.number().int(),
    minY: z.coerce.number().int(),
    maxX: z.coerce.number().int(),
    maxY: z.coerce.number().int(),
    category: categorySchema,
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

const regionsSchema = z.object({ category: categorySchema });

export default async function nodeRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = viewportSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const { category, ...bounds } = parsed.data;
    try {
      const nodes = await app.nodes.getNodesInBounds(bounds, category);
      return reply.send({ nodes });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/regions", async (req, reply) => {
    const parsed = regionsSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const regions = await app.nodes.getSpawnRegions(parsed.data.category);
      return reply.send({ regions });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
