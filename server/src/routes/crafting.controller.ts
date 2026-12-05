import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MAX_CRAFT_TIMES } from "../config/crafting.config.js";

const craftSchema = z.object({
  recipeKey: z.string().min(1).max(64),
  times: z.number().int().min(1).max(MAX_CRAFT_TIMES).default(1),
});

const CRAFT_CLIENT_ERRORS: Record<string, number> = {
  RECIPE_NOT_FOUND: 404,
  NOT_ENOUGH_MATERIALS: 409,
  INVALID_TIMES: 400,
  CRAFTING_BUSY: 409,
  NO_CRAFTING_JOB: 404,
  BUILDING_REQUIRED: 403,
};

export default async function craftingRoutes(app: FastifyInstance) {
  app.post("/cancel", async (req, reply) => {
    try {
      await app.crafting.cancel(req.player.kingdomId);
      return reply.send({ cancelled: true });
    } catch (err: any) {
      const status = CRAFT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/recipes", async (req, reply) => {
    try {
      const [recipes, job] = await Promise.all([
        app.crafting.listRecipes(req.player.kingdomId),
        app.crafting.activeJob(req.player.kingdomId),
      ]);
      return reply.send({ recipes, job });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/craft", async (req, reply) => {
    const parsed = craftSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const job = await app.crafting.craft(
        req.player.kingdomId,
        parsed.data.recipeKey,
        parsed.data.times,
      );
      return reply.send({ job });
    } catch (err: any) {
      const status = CRAFT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
