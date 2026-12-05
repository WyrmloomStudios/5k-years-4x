import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
vi.mock("../services/kingdom-power.js", () => ({
  recomputeKingdomPower: vi.fn(),
}));

const staleGarrison: { count: number | null } = { count: null };
vi.mock("../db/kingdom-troop.helpers.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../db/kingdom-troop.helpers.js")>();
  return {
    ...original,
    findKingdomTroopRowByType: async (
      ...args: Parameters<typeof original.findKingdomTroopRowByType>
    ) => {
      const row = await original.findKingdomTroopRowByType(...args);
      return row && staleGarrison.count !== null
        ? { ...row, count: staleGarrison.count }
        : row;
    },
  };
});

import {
  kingdomTroops,
  trainingQueues,
  troopStats,
  troops,
} from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import { runTroopTrainingJobForQueue } from "./troop.job.js";

let infantryId: string;

beforeAll(async () => {
  const [existing] = await testDb
    .select({ id: troops.id })
    .from(troops)
    .where(and(eq(troops.faction, "orc"), eq(troops.type, "infantry")))
    .limit(1);
  if (existing) {
    infantryId = existing.id;
    return;
  }
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 50,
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
      name: "Training Test Infantry",
      faction: "orc",
      type: "infantry",
      troopStatsId: stats!.id,
    })
    .returning();
  infantryId = troop!.id;
});

async function queueTraining(kingdomId: string, count: number) {
  const [queue] = await testDb
    .insert(trainingQueues)
    .values({
      kingdomId,
      troopType: "infantry",
      count,
      finishesAt: new Date(),
    })
    .returning();
  return queue!;
}

async function infantryHeld(kingdomId: string) {
  const rows = await testDb
    .select({ count: kingdomTroops.count })
    .from(kingdomTroops)
    .where(eq(kingdomTroops.kingdomId, kingdomId));
  return rows.reduce((sum, row) => sum + row.count, 0);
}

describe("training completion", () => {
  it("pays a queue out once when a second run read it before the first committed", async () => {
    const kingdom = await createKingdom(undefined, { faction: "orc" });
    const queue = await queueTraining(kingdom.id, 50);
    const staleRead = vi
      .spyOn(testDb.query.trainingQueues, "findFirst")
      .mockResolvedValue(queue);

    await runTroopTrainingJobForQueue(queue.id);
    await runTroopTrainingJobForQueue(queue.id);
    staleRead.mockRestore();

    expect(await infantryHeld(kingdom.id)).toBe(50);
  });

  it("adds to the garrison as it stands when the job writes, not a stale read", async () => {
    const kingdom = await createKingdom(undefined, { faction: "orc" });
    await testDb.insert(kingdomTroops).values({
      kingdomId: kingdom.id,
      troopId: infantryId,
      count: 20,
      woundedCount: 0,
    });
    const queue = await queueTraining(kingdom.id, 10);

    staleGarrison.count = 100;
    try {
      await runTroopTrainingJobForQueue(queue.id);
    } finally {
      staleGarrison.count = null;
    }

    expect(await infantryHeld(kingdom.id)).toBe(30);
  });
});
