import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../schedulers/troop.scheduler.js", () => ({
  scheduleTrainingCompletion: vi.fn(),
}));

import { kingdoms, trainingQueues } from "../db/schema.js";
import { createItem, createKingdom, testDb } from "../test/db.js";
import { ItemService } from "./item.service.js";

const svc = new ItemService(testDb);

const crate = (resource = "food", amount = 100) =>
  createItem({ effect: { kind: "resource_crate", resource, amount } });

async function kingdomFood(id: string) {
  const [k] = await testDb
    .select({ food: kingdoms.food })
    .from(kingdoms)
    .where(eq(kingdoms.id, id));
  return k!.food;
}

describe("ItemService", () => {
  let kingdomId: string;

  beforeEach(async () => {
    kingdomId = (await createKingdom()).id;
  });

  describe("grantItem", () => {
    it("stacks repeated grants", async () => {
      const item = await crate();
      await svc.grantItem(kingdomId, item.id, 3);
      const row = await svc.grantItem(kingdomId, item.id, 2);
      expect(row!.quantity).toBe(5);
    });

    it("rejects a non-positive quantity", async () => {
      const item = await crate();
      await expect(svc.grantItem(kingdomId, item.id, 0)).rejects.toThrow(
        "INVALID_QUANTITY",
      );
    });
  });

  describe("getKingdomInventory", () => {
    it("categorises, flags targets, and orders by category then size", async () => {
      const owned = [
        await createItem({ name: "Medal", type: "medal", effect: null }),
        await createItem({
          name: "Tome",
          effect: { kind: "commander_xp", amount: 1000 },
        }),
        await createItem({
          name: "Speed 5m",
          effect: { kind: "speedup_training", durationSeconds: 300 },
        }),
        await createItem({
          name: "Speed 1h",
          effect: { kind: "speedup_training", durationSeconds: 3600 },
        }),
        await crate("wood", 50_000),
        await crate("food", 1_000),
        await crate("food", 10_000),
        await createItem({ name: "Shard", type: "material", effect: null }),
      ];
      for (const item of owned) await svc.grantItem(kingdomId, item.id, 1);

      const inventory = await svc.getKingdomInventory(kingdomId);

      expect(
        inventory.map((entry) => [entry.category, entry.name, entry.amount]),
      ).toEqual([
        ["resources", owned[6]!.name, 10_000],
        ["resources", owned[5]!.name, 1_000],
        ["resources", owned[4]!.name, 50_000],
        ["speedups", "Speed 1h", null],
        ["speedups", "Speed 5m", null],
        ["materials", "Shard", null],
        ["medals", "Medal", null],
        ["other", "Tome", 1000],
      ]);
      const byName = new Map(inventory.map((entry) => [entry.name, entry]));
      expect(byName.get("Speed 1h")).toMatchObject({
        usable: true,
        bulkUsable: true,
        target: "trainingQueue",
        durationSeconds: 3600,
      });
      expect(byName.get("Tome")).toMatchObject({
        usable: true,
        target: "commander",
      });
      expect(byName.get("Medal")).toMatchObject({
        usable: false,
        target: null,
      });
      expect(byName.get(owned[6]!.name)).toMatchObject({
        usable: true,
        target: null,
        resource: "food",
      });
    });
  });

  describe("random resource chest", () => {
    it("grants each chest's fixed amount of a randomly chosen resource", async () => {
      const chest = await createItem({
        type: "consumable",
        effect: { kind: "random_resource_crate", amount: 10_000 },
      });
      await svc.grantItem(kingdomId, chest.id, 3);
      const before = await testDb
        .select({
          food: kingdoms.food,
          wood: kingdoms.wood,
          stone: kingdoms.stone,
          iron: kingdoms.iron,
        })
        .from(kingdoms)
        .where(eq(kingdoms.id, kingdomId));

      const res = await svc.useItem(kingdomId, chest.id, 3, {});

      const granted = res.result.granted as Array<{
        resource: "food" | "wood" | "stone" | "iron";
        amount: number;
      }>;
      expect(granted.reduce((sum, grant) => sum + grant.amount, 0)).toBe(
        30_000,
      );
      const after = await testDb
        .select({
          food: kingdoms.food,
          wood: kingdoms.wood,
          stone: kingdoms.stone,
          iron: kingdoms.iron,
        })
        .from(kingdoms)
        .where(eq(kingdoms.id, kingdomId));
      for (const resource of ["food", "wood", "stone", "iron"] as const) {
        const rolled = granted
          .filter((grant) => grant.resource === resource)
          .reduce((sum, grant) => sum + grant.amount, 0);
        expect(Number(after[0]![resource]) - Number(before[0]![resource])).toBe(
          rolled,
        );
      }
      for (const grant of granted) expect(grant.amount % 10_000).toBe(0);
      expect(res.remaining).toBe(0);
    });
  });

  describe("concurrent effects", () => {
    it("applies two different speed-ups used on one queue at once", async () => {
      const finishesAt = new Date(Date.now() + 2 * 3600 * 1000);
      const [queue] = await testDb
        .insert(trainingQueues)
        .values({ kingdomId, troopType: "infantry", count: 10, finishesAt })
        .returning();
      const hour = await createItem({
        effect: { kind: "speedup_training", durationSeconds: 3600 },
      });
      const fiveMinutes = await createItem({
        effect: { kind: "speedup_training", durationSeconds: 300 },
      });
      await svc.grantItem(kingdomId, hour.id, 1);
      await svc.grantItem(kingdomId, fiveMinutes.id, 1);

      await Promise.all([
        svc.useItem(kingdomId, hour.id, 1, { trainingQueueId: queue!.id }),
        svc.useItem(kingdomId, fiveMinutes.id, 1, {
          trainingQueueId: queue!.id,
        }),
      ]);

      const [after] = await testDb
        .select({ finishesAt: trainingQueues.finishesAt })
        .from(trainingQueues)
        .where(eq(trainingQueues.id, queue!.id));
      expect(finishesAt.getTime() - after!.finishesAt.getTime()).toBeCloseTo(
        3900 * 1000,
        -2,
      );
    });
  });

  describe("useItem", () => {
    it("consumes the stack and applies the effect", async () => {
      const item = await crate("food", 100);
      await svc.grantItem(kingdomId, item.id, 5);
      const before = await kingdomFood(kingdomId);

      const res = await svc.useItem(kingdomId, item.id, 2, {});

      expect(res.used).toBe(2);
      expect(res.remaining).toBe(3);
      expect(await kingdomFood(kingdomId)).toBe(before + 200);
    });

    it("can't use more than owned", async () => {
      const item = await crate();
      await svc.grantItem(kingdomId, item.id, 1);
      await expect(svc.useItem(kingdomId, item.id, 2, {})).rejects.toThrow(
        "NOT_ENOUGH_ITEMS",
      );
    });

    it("can't use an item you don't own", async () => {
      const item = await crate();
      await expect(svc.useItem(kingdomId, item.id, 1, {})).rejects.toThrow(
        "NOT_ENOUGH_ITEMS",
      );
    });

    it("rejects a non-positive quantity", async () => {
      const item = await crate();
      await svc.grantItem(kingdomId, item.id, 1);
      await expect(svc.useItem(kingdomId, item.id, 0, {})).rejects.toThrow(
        "INVALID_QUANTITY",
      );
    });

    it("throws for an unknown item", async () => {
      await expect(svc.useItem(kingdomId, randomUUID(), 1, {})).rejects.toThrow(
        "ITEM_NOT_FOUND",
      );
    });

    it("replays a repeated idempotency key without re-applying", async () => {
      const item = await crate("food", 100);
      await svc.grantItem(kingdomId, item.id, 5);
      const before = await kingdomFood(kingdomId);

      const key = randomUUID();
      const first = await svc.useItem(kingdomId, item.id, 1, {}, key);
      const replay = await svc.useItem(kingdomId, item.id, 1, {}, key);

      expect(replay).toEqual(first);
      expect(await kingdomFood(kingdomId)).toBe(before + 100);
    });

    it("rejects reusing another kingdom's idempotency key", async () => {
      const other = (await createKingdom()).id;
      const item = await crate();
      await svc.grantItem(other, item.id, 1);
      await svc.grantItem(kingdomId, item.id, 1);

      const key = randomUUID();
      await svc.useItem(other, item.id, 1, {}, key);
      await expect(svc.useItem(kingdomId, item.id, 1, {}, key)).rejects.toThrow(
        "IDEMPOTENCY_KEY_CONFLICT",
      );
    });
  });
});
