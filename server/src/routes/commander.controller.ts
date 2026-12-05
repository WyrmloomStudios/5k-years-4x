import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { roomRegistry } from "../registry/room.registry.js";
import {
  buildCommanderConfig,
  MAX_CUSTOM_SKILL_SLOTS,
} from "../config/commander.config.js";
import { equipmentSlotEnum } from "../db/schema.js";
import { AMMUNITION_SLOT_CAPACITY } from "../config/equipment.config.js";

const unlockSchema = z.object({
  commanderId: z.string().uuid(),
});

const commanderParamsSchema = z.object({
  commanderId: z.string().uuid(),
});

const upgradeStarSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
});

const equipCustomSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
  skillId: z.string().uuid(),
  slotNumber: z.number().int().min(1).max(MAX_CUSTOM_SKILL_SLOTS),
});

const equipItemSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
  itemId: z.string().uuid(),
});

const loadAmmunitionSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
  itemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(AMMUNITION_SLOT_CAPACITY),
});

const unequipItemSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
  slot: z.enum(equipmentSlotEnum.enumValues),
});

const EQUIPMENT_CLIENT_ERRORS: Record<string, number> = {
  KINGDOM_COMMANDER_NOT_FOUND: 404,
  ITEM_NOT_FOUND: 404,
  ITEM_NOT_EQUIPPABLE: 400,
  LEVEL_TOO_LOW: 403,
  NOT_ENOUGH_ITEMS: 409,
  COMMANDER_BUSY: 409,
  SLOT_EMPTY: 404,
  ITEM_NOT_AMMUNITION: 400,
  AMMUNITION_SLOT_FULL: 409,
  INVALID_QUANTITY: 400,
};

const talentParamsSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
});

const applyTalentsSchema = z.object({
  kingdomCommanderId: z.string().uuid(),
  allocation: z
    .array(
      z.object({
        talentId: z.string().uuid(),
        rank: z.number().int().min(0),
      }),
    )
    .max(256),
});

const TALENT_CLIENT_ERRORS: Record<string, number> = {
  KINGDOM_COMMANDER_NOT_FOUND: 404,
  TALENT_NOT_AVAILABLE: 404,
  TALENT_MAXED: 409,
  NO_TALENT_POINTS: 409,
  PREREQUISITE_NOT_MET: 409,
  DUPLICATE_TALENT: 400,
};

export default async function commanderRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    try {
      const result = await app.commanders.getAllCommanders();
      return reply.send({ commanders: result });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/config", async (_req, reply) => {
    return reply.send(buildCommanderConfig());
  });

  app.get("/:commanderId/medal-costs", async (req, reply) => {
    const parsed = commanderParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const costs = await app.commanders.getMedalCosts(
        req.player.kingdomId,
        parsed.data.commanderId,
      );
      return reply.send(costs);
    } catch (err: any) {
      if (err.message === "COMMANDER_NOT_FOUND") {
        return reply.status(404).send({ error: err.message });
      }
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/upgrade-star", async (req, reply) => {
    const parsed = upgradeStarSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const commander = await app.commanders.upgradeStar(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
      );
      return reply.send({ commander });
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        KINGDOM_COMMANDER_NOT_FOUND: 404,
        COMMANDER_NOT_UPGRADABLE: 403,
        MAX_STARS: 409,
        NOT_ENOUGH_MEDALS: 409,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/kingdom", async (req, reply) => {
    try {
      const result = await app.commanders.getKingdomCommanders(
        req.player.kingdomId,
      );
      return reply.send({ commanders: result });
    } catch (err) {
      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/equip-custom", async (req, reply) => {
    const parsed = equipCustomSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const equipped = await app.commanders.equipCustomSkill(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
        parsed.data.skillId,
        parsed.data.slotNumber,
      );
      return reply.status(201).send({ skill: equipped });
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        INVALID_SLOT: 400,
        KINGDOM_COMMANDER_NOT_FOUND: 404,
        SKILL_NOT_FOUND: 404,
        SKILL_NOT_EQUIPPABLE: 403,
        SKILL_ALREADY_EQUIPPED: 409,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/equipment/equip", async (req, reply) => {
    const parsed = equipItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      await app.equipment.equip(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
        parsed.data.itemId,
      );
      const [commander] = await app.commanders.getKingdomCommanders(
        req.player.kingdomId,
        [parsed.data.kingdomCommanderId],
      );
      return reply.send({ commander });
    } catch (err: any) {
      const status = EQUIPMENT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/equipment/load", async (req, reply) => {
    const parsed = loadAmmunitionSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      await app.equipment.loadAmmunition(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
        parsed.data.itemId,
        parsed.data.quantity,
      );
      const [commander] = await app.commanders.getKingdomCommanders(
        req.player.kingdomId,
        [parsed.data.kingdomCommanderId],
      );
      return reply.send({ commander });
    } catch (err: any) {
      const status = EQUIPMENT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/equipment/unequip", async (req, reply) => {
    const parsed = unequipItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      await app.equipment.unequip(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
        parsed.data.slot,
      );
      const [commander] = await app.commanders.getKingdomCommanders(
        req.player.kingdomId,
        [parsed.data.kingdomCommanderId],
      );
      return reply.send({ commander });
    } catch (err: any) {
      const status = EQUIPMENT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.get("/talents/:kingdomCommanderId", async (req, reply) => {
    const parsed = talentParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const talents = await app.commanders.getCommanderTalents(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
      );
      return reply.send(talents);
    } catch (err: any) {
      const status = TALENT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/talents/apply", async (req, reply) => {
    const parsed = applyTalentsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const talents = await app.commanders.applyTalentAllocation(
        req.player.kingdomId,
        parsed.data.kingdomCommanderId,
        parsed.data.allocation,
      );
      return reply.send(talents);
    } catch (err: any) {
      const status = TALENT_CLIENT_ERRORS[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });

  app.post("/unlock", async (req, reply) => {
    const parsed = unlockSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const commander = await app.commanders.unlockCommander(
        req.player.kingdomId,
        parsed.data.commanderId,
      );

      roomRegistry.sendCommanderUnlocked(req.player.playerId, commander);

      return reply.status(201).send({ commander });
    } catch (err: any) {
      const clientErrors: Record<string, number> = {
        COMMANDER_NOT_FOUND: 404,
        COMMANDER_NOT_UNLOCKABLE: 403,
        ALREADY_UNLOCKED: 409,
        NOT_ENOUGH_MEDALS: 409,
      };

      const status = clientErrors[err.message];
      if (status) return reply.status(status).send({ error: err.message });

      app.log.error(err);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
}
