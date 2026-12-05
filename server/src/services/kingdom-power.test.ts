import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { kingdoms, kingdomTroops, troops, troopStats } from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import { resetTroopCatalog } from "../db/troop-catalog.js";
import {
  computeKingdomPower,
  reconcileKingdomPowers,
  recomputeKingdomPower,
} from "./kingdom-power.js";

const TROOP_POWER = 13;

async function anyTroop() {
  const [existing] = await testDb
    .select({ id: troops.id, power: troopStats.power })
    .from(troops)
    .limit(1)
    .innerJoin(troopStats, eq(troops.troopStatsId, troopStats.id));
  if (existing) return existing;

  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 10,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 1,
      power: TROOP_POWER,
      woodCost: 1,
      stoneCost: 1,
      goldCost: 1,
      foodCost: 1,
      trainingSeconds: 1,
    })
    .returning();

  const [troop] = await testDb
    .insert(troops)
    .values({
      name: "Power Test Trooper",
      faction: "orc",
      type: "infantry",
      tier: 1,
      troopStatsId: stats!.id,
    })
    .returning();

  resetTroopCatalog();
  return { id: troop!.id, power: TROOP_POWER };
}

async function giveTroops(kingdomId: string, troopId: string, count: number) {
  await testDb
    .insert(kingdomTroops)
    .values({ kingdomId, troopId, count, woundedCount: 0 })
    .onConflictDoUpdate({
      target: [kingdomTroops.kingdomId, kingdomTroops.troopId],
      set: { count },
    });
}

async function storedPower(kingdomId: string) {
  const [row] = await testDb
    .select({ totalPower: kingdoms.totalPower })
    .from(kingdoms)
    .where(eq(kingdoms.id, kingdomId));
  return row?.totalPower ?? 0;
}

describe("kingdom power reconciliation", () => {
  it("repairs a kingdom whose troops were granted without a recompute", async () => {
    const kingdom = await createKingdom();
    const troop = await anyTroop();
    await giveTroops(kingdom.id, troop.id, 10);

    expect(await storedPower(kingdom.id)).toBe(0);

    const report = await reconcileKingdomPowers(testDb);

    expect(await storedPower(kingdom.id)).toBe(10 * troop.power);
    expect(report.corrected).toContainEqual({
      kingdomId: kingdom.id,
      stored: 0,
      computed: 10 * troop.power,
    });
  });

  it("reports no corrections when every kingdom is already in sync", async () => {
    const kingdom = await createKingdom();
    const troop = await anyTroop();
    await giveTroops(kingdom.id, troop.id, 7);
    await recomputeKingdomPower(testDb, kingdom.id);

    const report = await reconcileKingdomPowers(testDb);

    expect(report.checked).toBeGreaterThan(0);
    expect(report.corrected).toEqual([]);
  });

  it("agrees with the single-kingdom computation across many kingdoms", async () => {
    const troop = await anyTroop();
    const first = await createKingdom();
    const second = await createKingdom();
    const empty = await createKingdom();
    await giveTroops(first.id, troop.id, 3);
    await giveTroops(second.id, troop.id, 11);

    await reconcileKingdomPowers(testDb);

    for (const kingdom of [first, second, empty]) {
      expect(await storedPower(kingdom.id)).toBe(
        await computeKingdomPower(testDb, kingdom.id),
      );
    }
  });

  it("zeroes a kingdom whose stored power outlived its troops", async () => {
    const kingdom = await createKingdom();
    await testDb
      .update(kingdoms)
      .set({ totalPower: 999999 })
      .where(eq(kingdoms.id, kingdom.id));

    await reconcileKingdomPowers(testDb);

    expect(await storedPower(kingdom.id)).toBe(0);
  });
});
