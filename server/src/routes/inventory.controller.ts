import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MAX_USE_QUANTITY } from "../services/item.service.js";

const itemParamsSchema = z.object({
  itemId: z.string().uuid(),
});

const useSchema = z.object({
  itemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(MAX_USE_QUANTITY).default(1),
  trainingQueueId: z.string().uuid().optional(),
  commanderId: z.string().uuid().optional(),
  idempotencyKey: z.string().uuid().optional(),
});

export default async function inventoryRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    try {
      const inventory = await app.items.getKingdomInventory(
        req.player.kingdomId,
      );
      return reply.send({ inventory });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/:itemId", async (req, reply) => {
    const parsed = itemParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const item = await app.items.getInventoryItemDetail(
        req.player.kingdomId,
        parsed.data.itemId,
      );
      if (!item) return reply.status(404).send({ error: "ITEM_NOT_FOUND" });
      return reply.send({ item });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/use", async (req, reply) => {
    const parsed = useSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.items.useItem(
        req.player.kingdomId,
        parsed.data.itemId,
        parsed.data.quantity,
        {
          trainingQueueId: parsed.data.trainingQueueId,
          commanderId: parsed.data.commanderId,
        },
        parsed.data.idempotencyKey,
      );
      return reply.send(result);
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        INVALID_QUANTITY: 400,
        ITEM_NOT_FOUND: 404,
        ITEM_NOT_USABLE: 400,
        EFFECT_NOT_SUPPORTED: 400,
        NOT_BULK_USABLE: 400,
        NOT_ENOUGH_ITEMS: 400,
        MISSING_TARGET: 400,
        COMMANDER_NOT_FOUND: 404,
        QUEUE_NOT_FOUND: 404,
        QUEUE_ALREADY_COMPLETE: 409,
        INVALID_RESOURCE: 400,
        IDEMPOTENCY_KEY_CONFLICT: 409,
        DUPLICATE_REQUEST: 409,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
