import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});

vi.mock("../schedulers/battle.scheduler.js", () => ({
  scheduleBattleTick: vi.fn(),
  cancelBattleSchedule: vi.fn(),
}));
vi.mock("../schedulers/march.scheduler.js", () => ({
  scheduleMarchArrival: vi.fn(),
  scheduleMarchReturn: vi.fn(),
  scheduleGatherComplete: vi.fn(),
  cancelMarchSchedule: vi.fn(),
}));

import { marches, marchTroops, troops, troopStats } from "../db/schema.js";
import { FOLLOW_TICK_INTERVAL_MS } from "../config/march.config.js";
import { allyKingdoms, createKingdom, testDb } from "../test/db.js";
import { findBattleIdByParticipant } from "./battle.service.js";
import { applyMarchCharge, runBlockadeTick } from "./blockade.service.js";

const troopIdByType = new Map<string, string>();

beforeAll(async () => {
  for (const type of ["infantry", "cavalry", "spearmen"] as const) {
    const [existing] = await testDb
      .select({ id: troops.id })
      .from(troops)
      .where(eq(troops.type, type))
      .limit(1);
    if (existing) {
      troopIdByType.set(type, existing.id);
      continue;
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
        name: `Blockade Test ${type}`,
        faction: "orc",
        type,
        troopStatsId: stats!.id,
      })
      .returning();
    troopIdByType.set(type, troop!.id);
  }
});

async function createWall(
  kingdomId: string,
  troopType: string,
  position: { x: number; y: number },
): Promise<string> {
  const now = new Date();
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "attack",
      status: "holding",
      stance: "blockade",
      startX: position.x,
      startY: position.y,
      endX: position.x,
      endY: position.y,
      speedUnitsPerSecond: 50,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: now,
    })
    .returning({ id: marches.id });
  await testDb.insert(marchTroops).values({
    marchId: march!.id,
    troopId: troopIdByType.get(troopType)!,
    count: 1000,
    woundedCount: 0,
  });
  return march!.id;
}

async function createMover(
  kingdomId: string,
  troopType: string,
  path: { fromX: number; toX: number; y: number },
  speed: number,
  departedMsAgo: number,
  nowMs: number,
): Promise<string> {
  const distance = Math.abs(path.toX - path.fromX);
  const departedAt = new Date(nowMs - departedMsAgo);
  const arrivesAt = new Date(departedAt.getTime() + (distance / speed) * 1000);
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "attack",
      status: "marching",
      startX: path.fromX,
      startY: path.y,
      endX: path.toX,
      endY: path.y,
      speedUnitsPerSecond: speed,
      standoffRadius: 1,
      departedAt,
      arrivesAt,
    })
    .returning({ id: marches.id });
  await testDb.insert(marchTroops).values({
    marchId: march!.id,
    troopId: troopIdByType.get(troopType)!,
    count: 1000,
    woundedCount: 0,
  });
  return march!.id;
}

async function marchRow(marchId: string) {
  const [row] = await testDb
    .select()
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!;
}

describe("blockade zone of control", () => {
  it("intercepts a hostile march crossing the zone and starts a battle", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const moverKingdom = await createKingdom();
    const wall = await createWall(wallKingdom.id, "spearmen", { x: 50, y: 50 });
    const mover = await createMover(
      moverKingdom.id,
      "infantry",
      { fromX: 44, toX: 56, y: 50 },
      2,
      4_000,
      nowMs,
    );

    await runBlockadeTick(nowMs);

    const stopped = await marchRow(mover);
    expect(stopped.status).toBe("battling");
    expect(stopped.startX).toBe(stopped.endX);
    expect(Math.abs(stopped.endX - 50)).toBeLessThanOrEqual(3);

    const battleId = findBattleIdByParticipant(mover);
    expect(battleId).toBeTruthy();
    expect(findBattleIdByParticipant(wall)).toBe(battleId);
  });

  it("a same-kingdom march passes through freely", async () => {
    const nowMs = Date.now();
    const kingdom = await createKingdom();
    await createWall(kingdom.id, "spearmen", { x: 50, y: 50 });
    const ally = await createMover(
      kingdom.id,
      "infantry",
      { fromX: 44, toX: 56, y: 50 },
      2,
      4_000,
      nowMs,
    );

    await runBlockadeTick(nowMs);

    const row = await marchRow(ally);
    expect(row.status).toBe("marching");
    expect(findBattleIdByParticipant(ally)).toBeUndefined();
  });

  it("an allied kingdom's march passes through freely", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const allyKingdom = await createKingdom();
    await allyKingdoms(wallKingdom, allyKingdom);
    await createWall(wallKingdom.id, "spearmen", { x: 50, y: 50 });
    const ally = await createMover(
      allyKingdom.id,
      "infantry",
      { fromX: 44, toX: 56, y: 50 },
      2,
      4_000,
      nowMs,
    );

    await runBlockadeTick(nowMs);

    const row = await marchRow(ally);
    expect(row.status).toBe("marching");
    expect(row.endX).toBe(56);
    expect(findBattleIdByParticipant(ally)).toBeUndefined();
  });

  it("a march passing outside the zone is untouched", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const moverKingdom = await createKingdom();
    await createWall(wallKingdom.id, "spearmen", { x: 50, y: 50 });
    const mover = await createMover(
      moverKingdom.id,
      "infantry",
      { fromX: 44, toX: 56, y: 60 },
      2,
      4_000,
      nowMs,
    );

    await runBlockadeTick(nowMs);

    expect((await marchRow(mover)).status).toBe("marching");
  });

  it("a fast march cannot tunnel through between ticks", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const moverKingdom = await createKingdom();
    await createWall(wallKingdom.id, "spearmen", { x: 50, y: 50 });
    const mover = await createMover(
      moverKingdom.id,
      "cavalry",
      { fromX: 0, toX: 100, y: 50 },
      100,
      FOLLOW_TICK_INTERVAL_MS,
      nowMs,
    );

    await runBlockadeTick(nowMs);

    const stopped = await marchRow(mover);
    expect(stopped.status).toBe("battling");
    expect(stopped.endX).toBeCloseTo(47, 0);
  });

  it("a charged cavalry march punches through an infantry wall", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const moverKingdom = await createKingdom();
    await createWall(wallKingdom.id, "infantry", { x: 50, y: 50 });
    const charger = await createMover(
      moverKingdom.id,
      "cavalry",
      { fromX: 44, toX: 56, y: 50 },
      2,
      4_000,
      nowMs,
    );
    applyMarchCharge(charger, 30);

    await runBlockadeTick(nowMs);

    const row = await marchRow(charger);
    expect(row.status).toBe("marching");
    expect(findBattleIdByParticipant(charger)).toBeUndefined();
  });

  it("a spear wall stops a charged cavalry march", async () => {
    const nowMs = Date.now();
    const wallKingdom = await createKingdom();
    const moverKingdom = await createKingdom();
    const wall = await createWall(wallKingdom.id, "spearmen", { x: 50, y: 50 });
    const charger = await createMover(
      moverKingdom.id,
      "cavalry",
      { fromX: 44, toX: 56, y: 50 },
      2,
      4_000,
      nowMs,
    );
    applyMarchCharge(charger, 30);

    await runBlockadeTick(nowMs);

    const row = await marchRow(charger);
    expect(row.status).toBe("battling");
    const battleId = findBattleIdByParticipant(charger);
    expect(battleId).toBeTruthy();
    expect(findBattleIdByParticipant(wall)).toBe(battleId);
  });
});
