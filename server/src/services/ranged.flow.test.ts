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

import { testDb, createKingdom } from "../test/db.js";
import {
  marches,
  marchTroops,
  npcDefinitions,
  npcDefinitionTroops,
  npcs,
  npcSpawnRegions,
  troops,
  troopStats,
} from "../db/schema.js";
import {
  abortBattle,
  addDotStack,
  engageMarchWithNpc,
  findBattleIdByParticipant,
  getBattleState,
  runBattleTick,
  withdrawMarchFromBattle,
} from "./battle.service.js";
import { holdRangeOf, reachOf } from "./combat-range.js";
import { MarchService, PACED_LEG_COLUMNS } from "./march.service.js";
import { roomRegistry } from "../registry/room.registry.js";

const RANGED_TEST_TIER = 23;
let archerTroopId: string;
let infantryTroopId: string;
let fixtureSeq = 0;

async function createTroop(
  name: string,
  type: "archer" | "infantry",
  attackRange: number,
  speed: number,
): Promise<string> {
  const [existing] = await testDb
    .select({ id: troops.id })
    .from(troops)
    .where(
      and(
        eq(troops.faction, "orc"),
        eq(troops.type, type),
        eq(troops.tier, RANGED_TEST_TIER),
      ),
    )
    .limit(1);
  if (existing) return existing.id;

  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed,
      attackRange,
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
      name,
      faction: "orc",
      type,
      tier: RANGED_TEST_TIER,
      troopStatsId: stats!.id,
    })
    .returning();
  return troop!.id;
}

beforeAll(async () => {
  const seq = `${Date.now()}`;
  archerTroopId = await createTroop(
    `Ranged Test Archer ${seq}`,
    "archer",
    8,
    1,
  );
  infantryTroopId = await createTroop(
    `Ranged Test Infantry ${seq}`,
    "infantry",
    1,
    4,
  );
});

async function createMarch(
  kingdomId: string,
  troopId: string,
  troopCount: number,
  position: { x: number; y: number },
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
    })
    .returning({ id: marches.id });
  await testDb.insert(marchTroops).values({
    marchId: march!.id,
    troopId,
    count: troopCount,
    woundedCount: 0,
  });
  return march!.id;
}

async function createNpc(
  troopId: string,
  troopCount: number,
  position: { x: number; y: number },
): Promise<string> {
  const seq = `${++fixtureSeq}_${Date.now()}`;
  const [region] = await testDb
    .insert(npcSpawnRegions)
    .values({
      name: `Ranged Test Region ${seq}`,
      minX: 0,
      minY: 0,
      maxX: 1000,
      maxY: 1000,
      targetDensity: 0,
      tierMin: 1,
      tierMax: 1,
    })
    .returning();
  const [definition] = await testDb
    .insert(npcDefinitions)
    .values({
      key: `ranged_test_npc_${seq}`,
      name: "Test Raiders",
      portraitKey: "x",
      prefabKey: "x",
      type: "barbarian_camp",
      lootMultiplier: 1,
    })
    .returning();
  await testDb.insert(npcDefinitionTroops).values({
    npcDefinitionId: definition!.id,
    troopId,
    count: troopCount,
  });
  const [npc] = await testDb
    .insert(npcs)
    .values({
      type: "barbarian_camp",
      tier: 1,
      spawnRegionId: region!.id,
      npcDefinitionId: definition!.id,
      mapX: position.x,
      mapY: position.y,
      homeX: position.x,
      homeY: position.y,
      standoffRadius: 1,
      lootSeed: 1,
    })
    .returning({ id: npcs.id });
  return npc!.id;
}

function farSpot(): { x: number; y: number } {
  return {
    x: 50_000 + Math.floor(Math.random() * 1_000_000),
    y: 50_000 + Math.floor(Math.random() * 1_000_000),
  };
}

function healthy(battleId: string, armyId: string): number {
  const army = getBattleState(battleId)!.armies.find(
    (entry) => entry.id === armyId,
  )!;
  return army.troopGroups.reduce((sum, group) => sum + group.healthyCount, 0);
}

describe("range helpers", () => {
  it("reach is the longest range still standing", () => {
    expect(
      reachOf([
        { type: "infantry", count: 10, attackRange: 1 },
        { type: "archer", count: 5, attackRange: 8 },
        { type: "siege", count: 0, attackRange: 12 },
      ]),
    ).toBe(8);
  });

  it("holds at range only when nothing melee marches along", () => {
    expect(
      holdRangeOf([
        { type: "archer", count: 5, attackRange: 8 },
        { type: "siege", count: 2, attackRange: 6 },
      ]),
    ).toBe(6);
    expect(
      holdRangeOf([
        { type: "archer", count: 5, attackRange: 8 },
        { type: "infantry", count: 1, attackRange: 1 },
      ]),
    ).toBe(0);
    expect(holdRangeOf([])).toBe(0);
  });
});

describe("reachable standoff", () => {
  it("parks at hold range when the target is far, and short of it when already in range", () => {
    const home = { x: 0, y: 0 };
    expect(MarchService.reachableStandoff(home, { x: 50, y: 0 }, 2, 8)).toBe(
      10,
    );
    expect(MarchService.reachableStandoff(home, { x: 6, y: 0 }, 2, 8)).toBe(
      5.5,
    );
    expect(MarchService.reachableStandoff(home, { x: 2.2, y: 0 }, 2, 8)).toBe(
      2,
    );
  });
});

describe("ranged engagement", () => {
  it("archers hit from range while melee cannot answer, and the NPC closes in", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 6,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    expect(battleId).toBeTruthy();

    await runBattleTick(battleId);

    expect(healthy(battleId, raiders)).toBeLessThan(500);
    expect(healthy(battleId, archers)).toBe(500);

    const afterOneTick = getBattleState(battleId)!.armies.find(
      (entry) => entry.id === raiders,
    )!;
    expect(afterOneTick.npcX).toBeLessThan(spot.x + 6);
    expect(afterOneTick.npcX).toBeGreaterThan(spot.x + 2);

    for (let tick = 0; tick < 6; tick++) await runBattleTick(battleId);

    const closed = getBattleState(battleId)!.armies.find(
      (entry) => entry.id === raiders,
    )!;
    expect(closed.npcX!).toBeCloseTo(spot.x + 2, 1);
    expect(healthy(battleId, archers)).toBeLessThan(500);

    const [row] = await testDb
      .select({ mapX: npcs.mapX })
      .from(npcs)
      .where(eq(npcs.id, raiders));
    expect(row!.mapX).toBe(spot.x + 2);

    await abortBattle(battleId);
  });

  it("archers hold fire while their march is moving", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const now = new Date();
    const [march] = await testDb
      .insert(marches)
      .values({
        attackerKingdomId: kingdom.id,
        type: "attack",
        status: "marching",
        startX: spot.x,
        startY: spot.y,
        endX: spot.x,
        endY: spot.y + 40,
        speedUnitsPerSecond: 1,
        standoffRadius: 1,
        departedAt: now,
        arrivesAt: new Date(now.getTime() + 40_000),
      })
      .returning({ id: marches.id });
    await testDb.insert(marchTroops).values({
      marchId: march!.id,
      troopId: archerTroopId,
      count: 500,
      woundedCount: 0,
    });
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 5,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: march!.id,
      npcId: raiders,
    }))!;
    await runBattleTick(battleId);

    expect(healthy(battleId, raiders)).toBe(500);

    await abortBattle(battleId);
  });

  it("a march that arrived home stops shooting even if home is within range", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 6,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runBattleTick(battleId);
    const afterFirstTick = healthy(battleId, raiders);
    expect(afterFirstTick).toBeLessThan(500);

    await testDb
      .update(marches)
      .set({ status: "arrived" })
      .where(eq(marches.id, archers));
    await runBattleTick(battleId);

    expect(findBattleIdByParticipant(archers)).toBeUndefined();
    expect(getBattleState(battleId)).toBeUndefined();
    const [row] = await testDb
      .select({ count: marchTroops.count })
      .from(marchTroops)
      .where(eq(marchTroops.marchId, archers));
    expect(row!.count).toBe(500);
    const [npc] = await testDb
      .select({ status: npcs.status })
      .from(npcs)
      .where(eq(npcs.id, raiders));
    expect(npc!.status).toBe("idle");
  });

  it("withdrawing a march writes its casualties before it dissolves", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 2,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runBattleTick(battleId);
    const inBattle = healthy(battleId, archers);
    expect(inBattle).toBeLessThan(500);

    expect(await withdrawMarchFromBattle(archers)).toBe(true);
    expect(findBattleIdByParticipant(archers)).toBeUndefined();
    const [row] = await testDb
      .select({ count: marchTroops.count })
      .from(marchTroops)
      .where(eq(marchTroops.marchId, archers));
    expect(row!.count).toBe(inBattle);
    expect(await withdrawMarchFromBattle(archers)).toBe(false);

    await abortBattle(battleId);
  });

  it("an engagement survives a gap the longer side can still shoot across", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 9,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runBattleTick(battleId);

    const state = getBattleState(battleId);
    expect(state).toBeDefined();
    expect(state!.engagements.get(archers)?.has(raiders)).toBe(true);

    await abortBattle(battleId);
  });
});

async function npcRow(npcId: string) {
  const [row] = await testDb
    .select({
      mapX: npcs.mapX,
      mapY: npcs.mapY,
      homeX: npcs.homeX,
      homeY: npcs.homeY,
      status: npcs.status,
      inTransitUntil: npcs.inTransitUntil,
    })
    .from(npcs)
    .where(eq(npcs.id, npcId));
  return row!;
}

async function runUntilEnded(battleId: string, maxTicks: number) {
  for (let tick = 0; tick < maxTicks && getBattleState(battleId); tick++)
    await runBattleTick(battleId);
}

describe("npc leash", () => {
  it("keeps a march engaged out of weapon range while it is inside the leash zone", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 18,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runBattleTick(battleId);

    expect(getBattleState(battleId)!.engagements.get(archers)?.has(raiders)).toBe(true);
    const chaser = getBattleState(battleId)!.armies.find((entry) => entry.id === raiders)!;
    expect(chaser.npcX!).toBeLessThan(spot.x + 18);

    await abortBattle(battleId);
  });

  it("gives up past the leash, walks home immune, and resets", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const home = { x: spot.x + 18, y: spot.y };
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, home);

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runUntilEnded(battleId, 40);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(findBattleIdByParticipant(raiders)).toBeUndefined();
    const evaded = await npcRow(raiders);
    expect(evaded.status).toBe("idle");
    expect(evaded.mapX).toBe(home.x);
    expect(evaded.mapY).toBe(home.y);
    expect(evaded.inTransitUntil!.getTime()).toBeGreaterThan(Date.now());

    expect(await engageMarchWithNpc({ marchId: archers, npcId: raiders })).toBeNull();

    await testDb
      .update(npcs)
      .set({ inTransitUntil: new Date(Date.now() - 1000) })
      .where(eq(npcs.id, raiders));
    const rematch = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    expect(rematch).toBeTruthy();
    expect(healthy(rematch, raiders)).toBe(500);

    await abortBattle(rematch);
  });

  it("lets a march that leaves the leash zone break off, and the NPC walks home", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const home = { x: spot.x + 30, y: spot.y };
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, home);

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runUntilEnded(battleId, 5);

    expect(getBattleState(battleId)).toBeUndefined();
    const returned = await npcRow(raiders);
    expect(returned.mapX).toBe(home.x);
    expect(returned.inTransitUntil!.getTime()).toBeGreaterThan(Date.now());
    const [march] = await testDb
      .select({ status: marches.status })
      .from(marches)
      .where(eq(marches.id, archers));
    expect(march!.status).toBe("holding");
  });

  it("settles next to home when something else stands on it", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const home = { x: spot.x + 30, y: spot.y };
    const archers = await createMarch(kingdom.id, archerTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, home);
    await testDb
      .update(npcs)
      .set({ mapX: home.x - 2 })
      .where(eq(npcs.id, raiders));
    await createNpc(infantryTroopId, 10, home);

    const battleId = (await engageMarchWithNpc({
      marchId: archers,
      npcId: raiders,
    }))!;
    await runUntilEnded(battleId, 5);

    const settled = await npcRow(raiders);
    expect(settled.mapX === home.x && settled.mapY === home.y).toBe(false);
    expect(Math.hypot(settled.mapX - home.x, settled.mapY - home.y)).toBeLessThanOrEqual(1);
    expect(settled.inTransitUntil!.getTime()).toBeGreaterThan(Date.now());
  });
});
async function legSeconds(marchId: string): Promise<number> {
  const [row] = await testDb
    .select({ departedAt: marches.departedAt, arrivesAt: marches.arrivesAt })
    .from(marches)
    .where(eq(marches.id, marchId));
  return (row!.arrivesAt.getTime() - row!.departedAt.getTime()) / 1000;
}

describe("melee slow", () => {
  it("re-times a march moving through melee at 85% pace, then back to full once clear", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 2,
      y: spot.y,
    });

    const battleId = (await engageMarchWithNpc({
      marchId: infantry,
      npcId: raiders,
    }))!;

    const departedAt = new Date();
    await testDb
      .update(marches)
      .set({
        status: "marching",
        startX: spot.x,
        startY: spot.y,
        endX: spot.x - 20,
        endY: spot.y,
        departedAt,
        arrivesAt: new Date(departedAt.getTime() + 20_000),
      })
      .where(eq(marches.id, infantry));

    await runBattleTick(battleId);
    expect(await legSeconds(infantry)).toBeGreaterThan(20 / 0.85 - 0.5);
    expect(await legSeconds(infantry)).toBeLessThan(20 / 0.85 + 0.1);

    const npcArmy = getBattleState(battleId)!.armies.find(
      (entry) => entry.id === raiders,
    )!;
    npcArmy.npcX = spot.x + 7;
    await runBattleTick(battleId);
    expect(await legSeconds(infantry)).toBeLessThan(20.1);
    expect(await legSeconds(infantry)).toBeGreaterThan(19);

    await abortBattle(battleId);
  });
});

describe("remaining route", () => {
  it("keeps only the waypoints still ahead", () => {
    const departedAt = new Date(0);
    const route = MarchService.remainingRoute(
      {
        status: "marching",
        startX: 0,
        startY: 0,
        endX: 10,
        endY: 10,
        pathPoints: JSON.stringify([{ x: 10, y: 0 }]),
        departedAt,
        arrivesAt: new Date(20_000),
      },
      5_000,
    );
    expect(route.start.x).toBeCloseTo(5, 5);
    expect(route.start.y).toBeCloseTo(0, 5);
    expect(route.middle).toEqual([{ x: 10, y: 0 }]);
    expect(route.length).toBeCloseTo(15, 5);

    const later = MarchService.remainingRoute(
      {
        status: "marching",
        startX: 0,
        startY: 0,
        endX: 10,
        endY: 10,
        pathPoints: JSON.stringify([{ x: 10, y: 0 }]),
        departedAt,
        arrivesAt: new Date(20_000),
      },
      15_000,
    );
    expect(later.middle).toEqual([]);
    expect(later.start.x).toBeCloseTo(10, 5);
    expect(later.start.y).toBeCloseTo(5, 5);
    expect(later.length).toBeCloseTo(5, 5);
  });
});
async function setMoving(
  marchId: string,
  from: { x: number; y: number },
  status: "marching" | "battling",
  departedAt: Date,
) {
  await testDb
    .update(marches)
    .set({
      status,
      startX: from.x,
      startY: from.y,
      endX: from.x - 20,
      endY: from.y,
      departedAt,
      arrivesAt: new Date(departedAt.getTime() + 20_000),
    })
    .where(eq(marches.id, marchId));
}

async function pacedLeg(marchId: string) {
  const [row] = await testDb
    .select(PACED_LEG_COLUMNS)
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!;
}

describe("melee slow pacing", () => {
  it("slows a march still marked battling while it moves", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 2,
      y: spot.y,
    });
    const battleId = (await engageMarchWithNpc({
      marchId: infantry,
      npcId: raiders,
    }))!;
    await setMoving(infantry, spot, "battling", new Date());

    await runBattleTick(battleId);

    expect(await legSeconds(infantry)).toBeGreaterThan(20 / 0.85 - 0.5);
    expect(MarchService.legMultiplier(await pacedLeg(infantry))).toBeCloseTo(
      0.85,
      5,
    );
    await abortBattle(battleId);
  });

  it("returns a slowed leg to full pace when the battle ends", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 2,
      y: spot.y,
    });
    const battleId = (await engageMarchWithNpc({
      marchId: infantry,
      npcId: raiders,
    }))!;
    await setMoving(infantry, spot, "marching", new Date());
    await runBattleTick(battleId);
    expect(await legSeconds(infantry)).toBeGreaterThan(20 / 0.85 - 0.5);

    await abortBattle(battleId);

    expect(await legSeconds(infantry)).toBeLessThan(20.1);
    expect(MarchService.legMultiplier(await pacedLeg(infantry))).toBe(1);
  });

  it("stretches a leg still waiting to depart without moving its departure", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const departsAt = new Date(Date.now() + 5_000);
    await setMoving(infantry, spot, "marching", departsAt);

    const retimed = await new MarchService(testDb).retimeLeg(
      await pacedLeg(infantry),
      0.85,
      Date.now(),
    );

    expect(retimed).toBe("retimed");
    const leg = await pacedLeg(infantry);
    expect(leg.departedAt.getTime()).toBe(departsAt.getTime());
    expect(leg.startX).toBeCloseTo(spot.x, 3);
    expect(
      (leg.arrivesAt.getTime() - leg.departedAt.getTime()) / 1000,
    ).toBeCloseTo(20 / 0.85, 1);
    expect(MarchService.legMultiplier(leg)).toBeCloseTo(0.85, 5);
  });

  it("resets slowed legs at startup", async () => {
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const departedAt = new Date();
    await setMoving(infantry, spot, "marching", departedAt);
    await testDb
      .update(marches)
      .set({
        arrivesAt: new Date(departedAt.getTime() + (20 / 0.85) * 1000),
        paceMultiplier: 0.85,
        pacedLegDepartedAt: departedAt,
      })
      .where(eq(marches.id, infantry));

    await new MarchService(testDb).restoreAllPaces();

    expect(await legSeconds(infantry)).toBeLessThan(20.1);
    expect(MarchService.legMultiplier(await pacedLeg(infantry))).toBe(1);
  });
});
describe("debuff popups", () => {
  it("announces each new debuff once, not on refresh or every tick", async () => {
    const debuffs = vi
      .spyOn(roomRegistry, "broadcastBattleDebuffsApplied")
      .mockImplementation(() => undefined);
    const kingdom = await createKingdom();
    const spot = farSpot();
    const infantry = await createMarch(kingdom.id, infantryTroopId, 500, spot);
    const raiders = await createNpc(infantryTroopId, 500, {
      x: spot.x + 2,
      y: spot.y,
    });
    const battleId = (await engageMarchWithNpc({
      marchId: infantry,
      npcId: raiders,
    }))!;

    await runBattleTick(battleId);
    const firstTick = debuffs.mock.calls.flatMap((call) => call[1]);
    expect(firstTick).toEqual(
      expect.arrayContaining([
        { combatantId: infantry, debuff: "slow" },
        { combatantId: raiders, debuff: "slow" },
      ]),
    );
    expect(firstTick).toHaveLength(2);

    debuffs.mockClear();
    await runBattleTick(battleId);
    expect(debuffs).not.toHaveBeenCalled();

    const target = getBattleState(battleId)!.armies.find(
      (entry) => entry.id === raiders,
    )!;
    const now = Date.now();
    const bleed = {
      flavor: "bleed" as const,
      sourceArmyId: infantry,
      skillId: "test-bleed",
      total: 10,
      tickSeconds: 1,
      durationSeconds: 5,
    };
    addDotStack(target, bleed, now);
    addDotStack(target, bleed, now);
    await runBattleTick(battleId);
    const bleedCalls = debuffs.mock.calls.flatMap((call) => call[1]);
    expect(bleedCalls).toEqual([{ combatantId: raiders, debuff: "bleed" }]);

    debuffs.mockRestore();
    await abortBattle(battleId);
  });
});
