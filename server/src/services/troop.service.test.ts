import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { kingdoms } from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import { TroopService } from "./troop.service.js";

const svc = new TroopService(testDb);
const RICH = {
  food: 1000000,
  wood: 1000000,
  stone: 1000000,
  gold: 1000000,
};

describe("TroopService", () => {
  it("trains troops and deducts the exact cost", async () => {
    const k = await createKingdom(undefined, RICH);

    const res = await svc.trainTroops(k.id, "infantry", 2);
    expect(res.totalCost).toEqual({ food: 100, wood: 40, stone: 0, gold: 20 });

    const [after] = await testDb
      .select()
      .from(kingdoms)
      .where(eq(kingdoms.id, k.id));
    expect(after!.food).toBe(RICH.food - 100);
    expect(after!.gold).toBe(RICH.gold - 20);
  });

  it("rejects non-positive counts", async () => {
    const k = await createKingdom(undefined, RICH);
    await expect(svc.trainTroops(k.id, "infantry", 0)).rejects.toThrow(
      "INVALID_COUNT",
    );
    await expect(svc.trainTroops(k.id, "infantry", -5)).rejects.toThrow(
      "INVALID_COUNT",
    );
  });

  it("rejects an unknown troop type", async () => {
    const k = await createKingdom(undefined, RICH);
    await expect(svc.trainTroops(k.id, "dragon", 1)).rejects.toThrow(
      "INVALID_TROOP_TYPE",
    );
  });

  it("can't train without enough resources", async () => {
    const k = await createKingdom();
    await expect(svc.trainTroops(k.id, "infantry", 100)).rejects.toThrow(
      "NOT_ENOUGH_FOOD",
    );
  });

  it("caps the number of concurrent training queues", async () => {
    const k = await createKingdom(undefined, RICH);
    for (let i = 0; i < 5; i++) await svc.trainTroops(k.id, "infantry", 1);
    await expect(svc.trainTroops(k.id, "infantry", 1)).rejects.toThrow(
      "QUEUE_FULL",
    );
  });

  it("charges every parallel request and stops when funds run out", async () => {
    const k = await createKingdom(undefined, { ...RICH, food: 250 });

    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => svc.trainTroops(k.id, "infantry", 2)),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const [after] = await testDb
      .select()
      .from(kingdoms)
      .where(eq(kingdoms.id, k.id));
    expect(after!.food).toBe(50);
  });

  it("holds the queue cap under parallel requests", async () => {
    const k = await createKingdom(undefined, RICH);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => svc.trainTroops(k.id, "infantry", 1)),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
  });
});
