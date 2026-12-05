import { and, eq } from "drizzle-orm";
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
import { WEDGE_OVERRUN_DISTANCE } from "../config/march.config.js";
import { createKingdom, testDb } from "../test/db.js";
import {
  findBattleIdByParticipant,
  getBattleState,
  runBattleTick,
} from "./battle.service.js";
import { runBlockadeTick } from "./blockade.service.js";
import { noteCharge } from "./combat-speed.js";
import { runWedgeTick } from "./wedge.service.js";

const troopIdByType = new Map<string, string>();
const fixtureTier = 5_000_000 + Math.floor(Math.random() * 1_000_000);

beforeAll(async () => {
  for (const type of ["infantry", "cavalry", "spearmen"] as const) {
    const [existing] = await testDb
      .select({ id: troops.id })
      .from(troops)
      .where(
        and(
          eq(troops.type, type),
          eq(troops.faction, "human"),
          eq(troops.tier, fixtureTier),
        ),
      )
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
        name: `Wedge Test ${type}`,
        faction: "human",
        type,
        tier: fixtureTier,
        troopStatsId: stats!.id,
      })
      .returning();
    troopIdByType.set(type, troop!.id);
  }
});

function farSpot(): { x: number; y: number } {
  return {
    x: 400_000 + Math.floor(Math.random() * 1_000_000),
    y: 400_000 + Math.floor(Math.random() * 1_000_000),
  };
}

async function addTroops(marchId: string, troopType: string) {
  await testDb.insert(marchTroops).values({
    marchId,
    troopId: troopIdByType.get(troopType)!,
    count: 1000,
    woundedCount: 0,
  });
}

async function createHolder(
  kingdomId: string,
  troopType: string,
  position: { x: number; y: number },
  formation: { key: string; facing: number } | null = null,
): Promise<string> {
  const now = new Date();
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "attack",
      status: "holding",
      startX: position.x,
      startY: position.y,
      endX: position.x,
      endY: position.y,
      speedUnitsPerSecond: 1,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: now,
      ...(formation
        ? {
            formation: formation.key,
            formationPhase: "forming",
            formationPhaseEndsAt: new Date(now.getTime() - 1_000),
            formationFacing: formation.facing,
          }
        : {}),
    })
    .returning({ id: marches.id });
  await addTroops(march!.id, troopType);
  return march!.id;
}

async function createWedge(
  kingdomId: string,
  path: { fromX: number; toX: number; y: number },
  nowMs: number,
  options: { formed?: boolean; followMarchId?: string } = {},
): Promise<string> {
  const departedAt = new Date(nowMs - 8_000);
  const arrivesAt = new Date(
    departedAt.getTime() + Math.abs(path.toX - path.fromX) * 1000,
  );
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
      speedUnitsPerSecond: 1,
      standoffRadius: 1,
      departedAt,
      arrivesAt,
      followMarchId: options.followMarchId ?? null,
      formation: "wedge",
      formationPhase: "forming",
      formationPhaseEndsAt: new Date(
        options.formed === false ? nowMs + 60_000 : nowMs - 1_000,
      ),
    })
    .returning({ id: marches.id });
  await addTroops(march!.id, "cavalry");
  return march!.id;
}

async function marchRow(marchId: string) {
  const [row] = await testDb
    .select()
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!;
}

async function scenario(
  targetType: string,
  formation: { key: string; facing: number } | null = null,
) {
  const nowMs = Date.now();
  const spot = farSpot();
  const charger = await createKingdom();
  const defender = await createKingdom();
  const targetId = await createHolder(
    defender.id,
    targetType,
    { x: spot.x + 10, y: spot.y },
    formation,
  );
  return { nowMs, spot, charger, defender, targetId };
}

describe("wedge run-through", () => {
  it("charges the first hostile army in its path and rides on", async () => {
    const { nowMs, spot, charger, targetId } = await scenario("infantry");
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
    );

    await runWedgeTick(nowMs);

    const battleId = findBattleIdByParticipant(wedgeId);
    expect(battleId).toBeTruthy();
    const state = getBattleState(battleId!)!;
    const wedgeArmy = state.armies.find((army) => army.id === wedgeId)!;
    expect(wedgeArmy.pendingCharge?.targetId).toBe(targetId);
    expect((await marchRow(wedgeId)).endX).toBe(spot.x + 30);

    await runBattleTick(battleId!);

    const target = state.armies.find((army) => army.id === targetId)!;
    expect(
      target.troopGroups[0]!.startingHealthyCount -
        target.troopGroups[0]!.healthyCount,
    ).toBeGreaterThan(0);
    expect(wedgeArmy.pendingCharge).toBeUndefined();
  });

  it("overruns an army it was sent at instead of stopping on it", async () => {
    const { nowMs, spot, charger, targetId } = await scenario("infantry");
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 8, y: spot.y },
      nowMs,
      { followMarchId: targetId },
    );

    await runWedgeTick(nowMs);

    const wedge = await marchRow(wedgeId);
    expect(wedge.followMarchId).toBeNull();
    expect(wedge.endX).toBeCloseTo(spot.x + 10 + WEDGE_OVERRUN_DISTANCE);
    expect(findBattleIdByParticipant(wedgeId)).toBeTruthy();
  });

  it("breaks on a spear wall facing it", async () => {
    const { nowMs, spot, charger, targetId } = await scenario("spearmen", {
      key: "spear_wall",
      facing: Math.PI,
    });
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
    );

    await runWedgeTick(nowMs);

    const wedge = await marchRow(wedgeId);
    expect(wedge.formation).toBe("none");
    expect(wedge.endX).toBeLessThan(spot.x + 10);
    const battleId = findBattleIdByParticipant(wedgeId);
    expect(battleId).toBe(findBattleIdByParticipant(targetId));
    const wedgeArmy = getBattleState(battleId!)!.armies.find(
      (army) => army.id === wedgeId,
    )!;
    expect(wedgeArmy.pendingCharge).toBeUndefined();
  });

  it("charges a spear wall from behind", async () => {
    const { nowMs, spot, charger, targetId } = await scenario("spearmen", {
      key: "spear_wall",
      facing: 0,
    });
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
    );

    await runWedgeTick(nowMs);

    const battleId = findBattleIdByParticipant(wedgeId)!;
    const wedgeArmy = getBattleState(battleId)!.armies.find(
      (army) => army.id === wedgeId,
    )!;
    expect(wedgeArmy.pendingCharge?.targetId).toBe(targetId);
  });

  it("does nothing until the wedge has formed", async () => {
    const { nowMs, spot, charger } = await scenario("infantry");
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
      { formed: false },
    );

    await runWedgeTick(nowMs);

    expect(findBattleIdByParticipant(wedgeId)).toBeUndefined();
  });

  it("waits out its cooldown before charging again", async () => {
    const { nowMs, spot, charger } = await scenario("infantry");
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
    );
    noteCharge(wedgeId, nowMs - 1_000);

    await runWedgeTick(nowMs);

    expect(findBattleIdByParticipant(wedgeId)).toBeUndefined();
  });

  it("rides through an infantry blockade's zone", async () => {
    const nowMs = Date.now();
    const spot = farSpot();
    const charger = await createKingdom();
    const defender = await createKingdom();
    const wallId = await createHolder(defender.id, "infantry", {
      x: spot.x + 10,
      y: spot.y,
    });
    await testDb
      .update(marches)
      .set({ stance: "blockade" })
      .where(eq(marches.id, wallId));
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      new Date(nowMs).getTime() - 1_000,
    );

    await runBlockadeTick(nowMs);

    const wedge = await marchRow(wedgeId);
    expect(wedge.status).toBe("marching");
    expect(wedge.endX).toBe(spot.x + 30);
  });

  it("still breaks on a facing spear wall while its charge is on cooldown", async () => {
    const { nowMs, spot, charger } = await scenario("spearmen", {
      key: "spear_wall",
      facing: Math.PI,
    });
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x, toX: spot.x + 30, y: spot.y },
      nowMs,
    );
    noteCharge(wedgeId, nowMs - 1_000);

    await runWedgeTick(nowMs);

    expect((await marchRow(wedgeId)).formation).toBe("none");
    expect(findBattleIdByParticipant(wedgeId)).toBeTruthy();
  });

  it("is stopped by a blockading spear wall only from the front", async () => {
    for (const [facing, stopped] of [
      [Math.PI, true],
      [0, false],
    ] as const) {
      const nowMs = Date.now();
      const spot = farSpot();
      const charger = await createKingdom();
      const defender = await createKingdom();
      const wallId = await createHolder(
        defender.id,
        "spearmen",
        { x: spot.x + 10, y: spot.y },
        { key: "spear_wall", facing },
      );
      await testDb
        .update(marches)
        .set({ stance: "blockade" })
        .where(eq(marches.id, wallId));
      const wedgeId = await createWedge(
        charger.id,
        { fromX: spot.x, toX: spot.x + 30, y: spot.y },
        nowMs - 1_000,
      );

      await runBlockadeTick(nowMs);

      const wedge = await marchRow(wedgeId);
      expect(wedge.status === "marching").toBe(!stopped);
      expect(wedge.formation === "none").toBe(stopped);
    }
  });

  it("still finds a contact the wedge crossed while its leg was rewritten", async () => {
    const { nowMs, spot, charger, targetId } = await scenario("infantry");
    const wedgeId = await createWedge(
      charger.id,
      { fromX: spot.x - 3, toX: spot.x + 27, y: spot.y },
      nowMs - 10_000,
    );

    await runWedgeTick(nowMs - 10_000);
    expect(findBattleIdByParticipant(wedgeId)).toBeUndefined();

    await testDb
      .update(marches)
      .set({
        startX: spot.x + 15,
        departedAt: new Date(nowMs),
        arrivesAt: new Date(nowMs + 15_000),
      })
      .where(eq(marches.id, wedgeId));
    await runWedgeTick(nowMs);

    const battleId = findBattleIdByParticipant(wedgeId);
    expect(battleId).toBeTruthy();
    expect(
      getBattleState(battleId!)!.armies.find((army) => army.id === wedgeId)!
        .pendingCharge?.targetId,
    ).toBe(targetId);
  });
});
