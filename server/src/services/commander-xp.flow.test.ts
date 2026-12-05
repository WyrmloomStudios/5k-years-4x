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

import {
  commanders,
  kingdomCommanders,
  marches,
  marchTroops,
  troops,
  troopStats,
} from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import {
  abortBattle,
  engageMarchWithMarch,
  getBattleState,
  runBattleTick,
} from "./battle.service.js";

let troopId: string;
let fixtureSeq = 0;

const TROOP_POWER = 100;

beforeAll(async () => {
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 50,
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
      name: "XP Test Infantry",
      faction: "orc",
      type: "infantry",
      tier: 9,
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

async function createCatalogCommander(agility = 20): Promise<string> {
  const seq = `${++fixtureSeq}_${Date.now()}`;
  const [row] = await testDb
    .insert(commanders)
    .values({
      name: `XP Test Commander ${seq}`,
      type: ["infantry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: ["dps"],
      strength: 10,
      dexterity: 10,
      agility,
      intelligence: 10,
      siege: 10,
      leadership: 10,
    })
    .returning({ id: commanders.id });
  return row!.id;
}

async function ownCommander(
  kingdomId: string,
  commanderId: string,
  level = 1,
  experience = 0,
): Promise<string> {
  const [row] = await testDb
    .insert(kingdomCommanders)
    .values({
      kingdomId,
      commanderId,
      marchIconKey: "x",
      level,
      experience,
    })
    .returning({ id: kingdomCommanders.id });
  return row!.id;
}

async function createMarch(
  kingdomId: string,
  troopCount: number,
  position: { x: number; y: number },
  slots: { commander?: string; lieutenant?: string } = {},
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
      speedUnitsPerSecond: 50,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: now,
      commander: slots.commander,
      lieutenant: slots.lieutenant,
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

async function progressOf(kingdomCommanderId: string) {
  const [row] = await testDb
    .select({
      level: kingdomCommanders.level,
      experience: kingdomCommanders.experience,
    })
    .from(kingdomCommanders)
    .where(eq(kingdomCommanders.id, kingdomCommanderId));
  return row!;
}

async function runToConclusion(battleId: string): Promise<void> {
  for (let tick = 0; tick < 500; tick++) {
    if (!getBattleState(battleId)) return;
    await runBattleTick(battleId);
  }
  await abortBattle(battleId);
  throw new Error("battle did not conclude within 500 ticks");
}

const ORIGIN = { x: 400, y: 400 };

describe("commander-led marches", () => {
  it("can engage at all when a commander is attached", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const catalogId = await createCatalogCommander();
    await ownCommander(kingdomA.id, catalogId);

    const marchA = await createMarch(kingdomA.id, 100, ORIGIN, {
      commander: catalogId,
    });
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });

    expect(battleId).toBeTruthy();
    await abortBattle(battleId!);
  });

  it("resolves the owned row for both commander slots", async () => {
    const kingdom = await createKingdom();
    const enemy = await createKingdom();
    const leadCatalogId = await createCatalogCommander();
    const lieutenantCatalogId = await createCatalogCommander();
    const leadId = await ownCommander(kingdom.id, leadCatalogId);
    const lieutenantId = await ownCommander(kingdom.id, lieutenantCatalogId);

    const march = await createMarch(kingdom.id, 100, ORIGIN, {
      commander: leadCatalogId,
      lieutenant: lieutenantCatalogId,
    });
    const enemyMarch = await createMarch(enemy.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: march,
      defenderMarchId: enemyMarch,
    });
    const army = getBattleState(battleId!)!.armies.find(
      (candidate) => candidate.marchId === march,
    )!;

    const ids = army.commanderProgress!.map(
      (entry) => entry.kingdomCommanderId,
    );
    expect(ids).toHaveLength(2);
    expect(ids).toContain(leadId);
    expect(ids).toContain(lieutenantId);

    const lead = army.commanderProgress!.find(
      (entry) => entry.kingdomCommanderId === leadId,
    )!;
    const lieutenant = army.commanderProgress!.find(
      (entry) => entry.kingdomCommanderId === lieutenantId,
    )!;
    expect(lead.xpShare).toBe(1);
    expect(lieutenant.xpShare).toBeLessThan(lead.xpShare);

    await abortBattle(battleId!);
  });

  it("leaves commanderProgress empty for a march with no commander", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    const army = getBattleState(battleId!)!.armies.find(
      (candidate) => candidate.marchId === marchA,
    )!;

    expect(army.commanderProgress).toEqual([]);

    await abortBattle(battleId!);
  });

  it("ignores a commander the kingdom does not own", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const catalogId = await createCatalogCommander();
    await ownCommander(kingdomB.id, catalogId);

    const marchA = await createMarch(kingdomA.id, 100, ORIGIN, {
      commander: catalogId,
    });
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    const army = getBattleState(battleId!)!.armies.find(
      (candidate) => candidate.marchId === marchA,
    )!;

    expect(army.commanderProgress).toEqual([]);

    await abortBattle(battleId!);
  });
});

describe("commander XP on battle conclusion", () => {
  it("awards XP to the winning march's commander", async () => {
    const winnerKingdom = await createKingdom();
    const loserKingdom = await createKingdom();
    const catalogId = await createCatalogCommander();
    const ownedId = await ownCommander(winnerKingdom.id, catalogId);

    const winnerMarch = await createMarch(winnerKingdom.id, 500, ORIGIN, {
      commander: catalogId,
    });
    const loserMarch = await createMarch(loserKingdom.id, 50, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: winnerMarch,
      defenderMarchId: loserMarch,
    });
    await runToConclusion(battleId!);

    const progress = await progressOf(ownedId);
    expect(progress.experience).toBeGreaterThan(0);
  });

  it("does not touch commanders belonging to another kingdom", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const bystanderKingdom = await createKingdom();

    const catalogId = await createCatalogCommander();
    const ownedId = await ownCommander(kingdomA.id, catalogId);

    const bystanderCatalogId = await createCatalogCommander();
    const bystanderId = await ownCommander(
      bystanderKingdom.id,
      bystanderCatalogId,
      4,
      55,
    );

    const marchA = await createMarch(kingdomA.id, 500, ORIGIN, {
      commander: catalogId,
    });
    const marchB = await createMarch(kingdomB.id, 50, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    await runToConclusion(battleId!);

    expect(await progressOf(bystanderId)).toEqual({ level: 4, experience: 55 });
    expect((await progressOf(ownedId)).experience).toBeGreaterThan(0);
  });

  it("gives the lieutenant a smaller award than the lead", async () => {
    const kingdom = await createKingdom();
    const enemy = await createKingdom();
    const leadCatalogId = await createCatalogCommander();
    const lieutenantCatalogId = await createCatalogCommander();
    const leadId = await ownCommander(kingdom.id, leadCatalogId);
    const lieutenantId = await ownCommander(kingdom.id, lieutenantCatalogId);

    const march = await createMarch(kingdom.id, 500, ORIGIN, {
      commander: leadCatalogId,
      lieutenant: lieutenantCatalogId,
    });
    const enemyMarch = await createMarch(enemy.id, 50, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: march,
      defenderMarchId: enemyMarch,
    });
    await runToConclusion(battleId!);

    const lead = await progressOf(leadId);
    const lieutenant = await progressOf(lieutenantId);

    expect(lead.experience).toBeGreaterThan(lieutenant.experience);
  });

  it("awards nothing when the commander destroyed no power", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const catalogId = await createCatalogCommander();
    const ownedId = await ownCommander(kingdomA.id, catalogId);

    const marchA = await createMarch(kingdomA.id, 100, ORIGIN, {
      commander: catalogId,
    });
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    await abortBattle(battleId!);

    expect(await progressOf(ownedId)).toEqual({ level: 1, experience: 0 });
  });
});
