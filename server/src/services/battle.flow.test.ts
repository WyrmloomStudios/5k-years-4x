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

import { rage, table } from "../db/seeds/skill-effect.builders.js";
import type { EffectTrigger } from "../db/schema.js";
import type { EquippedSkill } from "./skill-effect.js";
import {
  kingdomInventory,
  kingdomTroops,
  kingdomStats,
  mail,
  marches,
  marchTroops,
  npcDefinitions,
  npcDefinitionTroops,
  npcs,
  npcSpawnRegions,
  players,
  troops,
  troopStats,
} from "../db/schema.js";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import { NPC_KILL_LOOT, npcLootItemKey } from "../config/npc.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { allyKingdoms, createItem, createKingdom, testDb } from "../test/db.js";
import {
  abortBattle,
  applyStatus,
  engageMarchWithMarch,
  engageMarchWithNpc,
  findBattleIdByParticipant,
  getBattleState,
  maxTurnsPerBattle,
  npcLootQuantity,
  requestSkillCast,
  resetInterruptedBattles,
  runBattleTick,
  setKingdomRollOverride,
} from "./battle.service.js";
import { effectiveRolls } from "./battle.service.js";
import { runFollowTick } from "../jobs/march-follow.job.js";
import {
  scheduleMarchArrival,
  scheduleMarchReturn,
} from "../schedulers/march.scheduler.js";
import { equippedFixture } from "../test/skill-fixtures.js";
import { AllianceService } from "./alliance.service.js";
import { handleMarchArrival, handleMarchReturn } from "../jobs/march.job.js";
import { MarchService } from "./march.service.js";

let troopId: string;
let fixtureSeq = 0;

beforeAll(async () => {
  const [existing] = await testDb.select().from(troops).limit(1);
  if (existing) {
    troopId = existing.id;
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
      name: "Test Infantry",
      faction: "orc",
      type: "infantry",
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

async function createMarch(
  kingdomId: string,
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
      speedUnitsPerSecond: 50,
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
  troopCount: number,
  position: { x: number; y: number },
  lootMultiplier = 1,
): Promise<string> {
  const seq = `${++fixtureSeq}_${Date.now()}`;
  const [region] = await testDb
    .insert(npcSpawnRegions)
    .values({
      name: `Battle Test Region ${seq}`,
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
      key: `battle_test_npc_${seq}`,
      name: "Test Barbarians",
      portraitKey: "x",
      prefabKey: "x",
      type: "barbarian_camp",
      lootMultiplier,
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
      lootSeed: 1,
    })
    .returning({ id: npcs.id });
  return npc!.id;
}

async function marchTroopCounts(marchId: string) {
  const [row] = await testDb
    .select({
      count: marchTroops.count,
      woundedCount: marchTroops.woundedCount,
    })
    .from(marchTroops)
    .where(eq(marchTroops.marchId, marchId));
  return row!;
}

async function marchStatus(marchId: string): Promise<string> {
  const [row] = await testDb
    .select({ status: marches.status })
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!.status;
}

const ORIGIN = { x: 100, y: 100 };

describe("engagement", () => {
  it("starts a battle between two hostile marches with a mutual edge", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });

    expect(battleId).toBeTruthy();
    expect(findBattleIdByParticipant(marchA)).toBe(battleId);
    expect(findBattleIdByParticipant(marchB)).toBe(battleId);
    const state = getBattleState(battleId!)!;
    expect(state.armies).toHaveLength(2);
    expect(state.engagements.get(marchA)?.has(marchB)).toBe(true);
    expect(state.engagements.get(marchB)?.has(marchA)).toBe(true);

    await abortBattle(battleId!);
  });

  it("never starts a fight between marches of the same kingdom", async () => {
    const kingdom = await createKingdom();
    const marchA = await createMarch(kingdom.id, 100, ORIGIN);
    const marchB = await createMarch(kingdom.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });

    expect(battleId).toBeNull();
    expect(findBattleIdByParticipant(marchA)).toBeUndefined();
  });

  it("a march already fighting cannot open a second battle", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const kingdomC = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const marchC = await createMarch(kingdomC.id, 100, ORIGIN);

    const firstBattleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    const secondBattleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchC,
    });

    expect(secondBattleId).toBeNull();
    expect(findBattleIdByParticipant(marchA)).toBe(firstBattleId);
    expect(findBattleIdByParticipant(marchC)).toBeUndefined();

    await abortBattle(firstBattleId!);
  });

  it("attacking a fighting march joins its battle with an edge to the target only", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const kingdomC = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const marchC = await createMarch(kingdomC.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    const joinedBattleId = await engageMarchWithMarch({
      attackerMarchId: marchC,
      defenderMarchId: marchA,
    });

    expect(joinedBattleId).toBe(battleId);
    const state = getBattleState(battleId!)!;
    expect(state.armies).toHaveLength(3);
    expect(state.engagements.get(marchC)?.has(marchA)).toBe(true);
    expect(state.engagements.get(marchC)?.has(marchB)).toBe(false);
    expect(state.engagements.get(marchB)?.has(marchC)).toBe(false);

    await abortBattle(battleId!);
  });
});

describe("battle ticks", () => {
  it("applies symmetric casualties in memory but writes NOTHING to the DB mid-fight", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);

    const state = getBattleState(battleId)!;
    const armyA = state.armies.find((army) => army.id === marchA)!;
    expect(armyA.troopGroups[0]!.healthyCount).toBe(99);
    expect(armyA.troopGroups[0]!.woundedCount).toBe(1);
    expect(armyA.troopGroups[0]!.damageCarry).toBe(25);
    expect(state.turnHistory).toHaveLength(1);

    const dbCounts = await marchTroopCounts(marchA);
    expect(dbCounts.count).toBe(100);
    expect(dbCounts.woundedCount).toBe(0);

    await abortBattle(battleId);
  });

  it("eliminates a wiped army: persists counts, breaks the march home, releases the victor, ends the battle", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const bigMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const smallMarch = await createMarch(kingdomB.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: bigMarch,
      defenderMarchId: smallMarch,
    }))!;
    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(findBattleIdByParticipant(bigMarch)).toBeUndefined();
    expect(findBattleIdByParticipant(smallMarch)).toBeUndefined();

    const loserCounts = await marchTroopCounts(smallMarch);
    expect(loserCounts.count).toBe(0);
    expect(loserCounts.woundedCount).toBe(8);
    expect(await marchStatus(smallMarch)).toBe("broken");

    const winnerCounts = await marchTroopCounts(bigMarch);
    expect(winnerCounts.count).toBe(1000);
    expect(winnerCounts.woundedCount).toBe(0);
    expect(await marchStatus(bigMarch)).toBe("holding");
  });

  it("chain: when the shared opponent dies, both its attackers are released", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const kingdomC = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 1000, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 10, ORIGIN);
    const marchC = await createMarch(kingdomC.id, 1000, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await engageMarchWithMarch({
      attackerMarchId: marchC,
      defenderMarchId: marchB,
    });

    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(await marchStatus(marchB)).toBe("broken");
    expect(await marchStatus(marchA)).toBe("holding");
    expect(await marchStatus(marchC)).toBe("holding");
    expect(findBattleIdByParticipant(marchA)).toBeUndefined();
    expect(findBattleIdByParticipant(marchC)).toBeUndefined();
  });

  it("breaks only the out-of-range edge: retreating from one enemy keeps you fighting the other", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const kingdomC = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 500, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 500, ORIGIN);
    const marchC = await createMarch(kingdomC.id, 500, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await engageMarchWithMarch({
      attackerMarchId: marchC,
      defenderMarchId: marchA,
    });

    await runBattleTick(battleId);

    await testDb
      .update(marches)
      .set({ startX: 900, startY: 900, endX: 900, endY: 900 })
      .where(eq(marches.id, marchB));

    await runBattleTick(battleId);

    const state = getBattleState(battleId);
    expect(state).toBeDefined();
    expect(findBattleIdByParticipant(marchB)).toBeUndefined();
    expect(findBattleIdByParticipant(marchA)).toBe(battleId);
    expect(findBattleIdByParticipant(marchC)).toBe(battleId);
    expect(state!.engagements.get(marchA)?.has(marchC)).toBe(true);

    const releasedCounts = await marchTroopCounts(marchB);
    expect(releasedCounts.count).toBeLessThan(500);
    const fightingCounts = await marchTroopCounts(marchA);
    expect(fightingCounts.count).toBe(500);

    await abortBattle(battleId);
  });

  it("a stunned army deals no damage but still takes it", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const state = getBattleState(battleId)!;
    applyStatus(
      state.armies.find((army) => army.id === marchA)!,
      "stun",
      60,
    );

    await runBattleTick(battleId);

    const armyA = state.armies.find((army) => army.id === marchA)!;
    const armyB = state.armies.find((army) => army.id === marchB)!;
    expect(armyA.troopGroups[0]!.healthyCount).toBe(99);
    expect(armyB.troopGroups[0]!.healthyCount).toBe(100);

    await abortBattle(battleId);
  });

  it("force-ends at MAX_BATTLE_SECONDS", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    getBattleState(battleId)!.currentTurn = maxTurnsPerBattle();

    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(findBattleIdByParticipant(marchA)).toBeUndefined();
  });
});

async function tickOneSecond(battleId: string): Promise<void> {
  const turns = Math.round(1 / BATTLE_CONFIG.TICK_SECONDS);
  for (let turn = 0; turn < turns; turn++) await runBattleTick(battleId);
}

describe("rage", () => {
  it("charges from both landing attacks and taking them", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);

    const state = getBattleState(battleId)!;
    for (const army of state.armies) {
      expect(army.rage).toBe(
        BATTLE_CONFIG.RAGE_PER_ATTACK + BATTLE_CONFIG.RAGE_PER_HIT_TAKEN,
      );
    }

    await abortBattle(battleId);
  });

  it("charges per attack, so a faster commander reaches its skill sooner", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const fastMarch = await createMarch(kingdomA.id, 100, ORIGIN);
    const targetMarch = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: fastMarch,
      defenderMarchId: targetMarch,
    }))!;

    const state = getBattleState(battleId)!;
    const fastArmy = state.armies.find((army) => army.id === fastMarch)!;
    const targetArmy = state.armies.find((army) => army.id === targetMarch)!;
    applyStatus(targetArmy, "stun", 60);
    fastArmy.attacksPerSecond = 4;
    fastArmy.attackCredit = 0;
    targetArmy.attackCredit = 0;

    await tickOneSecond(battleId);

    expect(fastArmy.rage).toBe(4 * BATTLE_CONFIG.RAGE_PER_ATTACK);
    expect(targetArmy.rage).toBe(4 * BATTLE_CONFIG.RAGE_PER_HIT_TAKEN);

    await abortBattle(battleId);
  });

  it("never charges past the cap", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const state = getBattleState(battleId)!;
    for (const army of state.armies) army.rage = BATTLE_CONFIG.RAGE_MAX - 10;

    await runBattleTick(battleId);

    for (const army of state.armies) {
      expect(army.rage).toBe(BATTLE_CONFIG.RAGE_MAX);
    }

    await abortBattle(battleId);
  });
});

describe("rage generation", () => {
  function rageSkill(amount: number, trigger: EffectTrigger): EquippedSkill {
    return {
      skillId: `rage_${trigger}`,
      name: "Rage Test",
      type: "passive",
      targetType: "self",
      rageRequirement: 0,
      animationKey: null,
      level: 1,
      effects: [rage(table(amount), trigger)],
      attributes: {},
    };
  }

  it("adds triggered rage on top of the baseline charge", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const state = getBattleState(battleId)!;
    const armyA = state.armies.find((army) => army.id === marchA)!;
    const armyB = state.armies.find((army) => army.id === marchB)!;
    armyA.skills = [rageSkill(3, "on_attack")];

    await runBattleTick(battleId);

    const baseline =
      BATTLE_CONFIG.RAGE_PER_ATTACK + BATTLE_CONFIG.RAGE_PER_HIT_TAKEN;
    expect(armyA.rage).toBe(baseline + 3);
    expect(armyB.rage).toBe(baseline);

    await abortBattle(battleId);
  });

  it("pays per attack, so a faster army banks more rage", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const fastMarch = await createMarch(kingdomA.id, 100, ORIGIN);
    const targetMarch = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: fastMarch,
      defenderMarchId: targetMarch,
    }))!;
    const state = getBattleState(battleId)!;
    const fastArmy = state.armies.find((army) => army.id === fastMarch)!;
    const targetArmy = state.armies.find((army) => army.id === targetMarch)!;
    applyStatus(targetArmy, "stun", 60);
    fastArmy.skills = [rageSkill(3, "on_attack")];
    fastArmy.attacksPerSecond = 4;
    fastArmy.attackCredit = 0;
    targetArmy.attackCredit = 0;

    await tickOneSecond(battleId);

    expect(fastArmy.rage).toBe(4 * BATTLE_CONFIG.RAGE_PER_ATTACK + 4 * 3);

    await abortBattle(battleId);
  });

  it("banks fractional rage across turns instead of dropping it", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const state = getBattleState(battleId)!;
    const armyA = state.armies.find((army) => army.id === marchA)!;
    armyA.skills = [rageSkill(0.5, "on_attack")];

    for (const army of state.armies) {
      army.attacksPerSecond = 1 / BATTLE_CONFIG.TICK_SECONDS;
      army.attackCredit = 0;
    }

    await runBattleTick(battleId);
    const baseline =
      BATTLE_CONFIG.RAGE_PER_ATTACK + BATTLE_CONFIG.RAGE_PER_HIT_TAKEN;
    expect(armyA.rage).toBe(baseline);
    expect(armyA.rageCarry).toBe(0.5);

    await runBattleTick(battleId);
    expect(armyA.rage).toBe(2 * baseline + 1);
    expect(armyA.rageCarry).toBe(0);

    await abortBattle(battleId);
  });

  it("leaves rage untouched when no army carries a rage effect", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);

    const state = getBattleState(battleId)!;
    for (const army of state.armies) {
      expect(army.rageCarry).toBeUndefined();
      expect(army.rage).toBe(
        BATTLE_CONFIG.RAGE_PER_ATTACK + BATTLE_CONFIG.RAGE_PER_HIT_TAKEN,
      );
    }

    await abortBattle(battleId);
  });
});

describe("damage broadcast", () => {
  type DamageBroadcast = Parameters<
    typeof roomRegistry.broadcastBattleArmiesDamaged
  >;

  function lastDamageBroadcast(spy: { mock: { calls: DamageBroadcast[] } }) {
    const call = spy.mock.calls.at(-1);
    expect(call).toBeDefined();
    const [, entries, , turnMs] = call!;
    return { entries, turnMs };
  }

  it("sends one hit per landed attack, summing to the turn's damage", async () => {
    const damagedSpy = vi.spyOn(roomRegistry, "broadcastBattleArmiesDamaged");
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);

    const { entries, turnMs } = lastDamageBroadcast(damagedSpy);
    expect(turnMs).toBe(BATTLE_CONFIG.TICK_SECONDS * 1000);
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry.hits).toHaveLength(1);
      expect(entry.hits[0]!.type).toBe("normal");
      expect(entry.hits.reduce((sum, hit) => sum + hit.amount, 0)).toBe(
        entry.damage,
      );
    }

    damagedSpy.mockRestore();
    await abortBattle(battleId);
  });

  it("gives a defender one hit per incoming attack when several armies gang up", async () => {
    const damagedSpy = vi.spyOn(roomRegistry, "broadcastBattleArmiesDamaged");
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const kingdomC = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 500, ORIGIN);
    const defenderMarch = await createMarch(kingdomB.id, 500, ORIGIN);
    const marchC = await createMarch(kingdomC.id, 500, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: defenderMarch,
    }))!;
    await engageMarchWithMarch({
      attackerMarchId: marchC,
      defenderMarchId: defenderMarch,
    });
    await runBattleTick(battleId);

    const { entries } = lastDamageBroadcast(damagedSpy);
    const defenderEntry = entries.find(
      (entry) => entry.combatantId === defenderMarch,
    )!;

    expect(defenderEntry.hits).toHaveLength(2);
    expect(defenderEntry.hits.reduce((sum, hit) => sum + hit.amount, 0)).toBe(
      defenderEntry.damage,
    );
    for (const hit of defenderEntry.hits) {
      expect(hit.amount).toBeGreaterThan(0);
    }

    damagedSpy.mockRestore();
    await abortBattle(battleId);
  });

  it("says nothing about an army that lost no bodies", async () => {
    const damagedSpy = vi.spyOn(roomRegistry, "broadcastBattleArmiesDamaged");
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const state = getBattleState(battleId)!;
    applyStatus(
      state.armies.find((army) => army.id === marchA)!,
      "stun",
      60,
    );

    await runBattleTick(battleId);

    const { entries } = lastDamageBroadcast(damagedSpy);
    expect(entries.map((entry) => entry.combatantId)).toEqual([marchA]);

    damagedSpy.mockRestore();
    await abortBattle(battleId);
  });
});

describe("battle end and rollback", () => {
  it("flushes kingdom kill stats once, at battle end", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    await testDb.insert(kingdomStats).values({ kingdomId: kingdomA.id });
    await testDb.insert(kingdomStats).values({ kingdomId: kingdomB.id });
    const bigMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const smallMarch = await createMarch(kingdomB.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: bigMarch,
      defenderMarchId: smallMarch,
    }))!;
    await runBattleTick(battleId);

    const [statsA] = await testDb
      .select()
      .from(kingdomStats)
      .where(eq(kingdomStats.kingdomId, kingdomA.id));
    const [statsB] = await testDb
      .select()
      .from(kingdomStats)
      .where(eq(kingdomStats.kingdomId, kingdomB.id));

    expect(statsA!.kills).toBe(2);
    expect(statsA!.woundedGiven).toBe(8);
    expect(statsB!.deaths).toBe(2);
    expect(statsB!.woundedReceived).toBe(8);
    expect(statsB!.woundedGiven + statsB!.kills).toBe(0);
    expect(statsA!.woundedReceived + statsA!.deaths).toBe(0);
  });

  it("does not write stats while the fight is still running", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    await testDb.insert(kingdomStats).values({ kingdomId: kingdomA.id });
    await testDb.insert(kingdomStats).values({ kingdomId: kingdomB.id });
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);

    const [statsA] = await testDb
      .select()
      .from(kingdomStats)
      .where(eq(kingdomStats.kingdomId, kingdomA.id));
    expect(statsA!.kills).toBe(0);
    expect(statsA!.woundedReceived).toBe(0);

    await abortBattle(battleId);
  });

  it("abortBattle rolls everything back: no persistence, armies freed", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);
    await abortBattle(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(findBattleIdByParticipant(marchA)).toBeUndefined();
    expect(findBattleIdByParticipant(marchB)).toBeUndefined();

    const countsA = await marchTroopCounts(marchA);
    expect(countsA.count).toBe(100);
    expect(countsA.woundedCount).toBe(0);
    expect(await marchStatus(marchA)).toBe("holding");

    const rematchId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });
    expect(rematchId).toBeTruthy();
    await abortBattle(rematchId!);
  });
});

describe("battle report mail", () => {
  async function kingdomMail(kingdomId: string) {
    const rows = await testDb
      .select()
      .from(mail)
      .where(eq(mail.recipientKingdomId, kingdomId));
    return rows;
  }

  it("mails every march owner a war report with losses, kills, and power", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const bigMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const smallMarch = await createMarch(kingdomB.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: bigMarch,
      defenderMarchId: smallMarch,
    }))!;
    await runBattleTick(battleId);

    const [winnerMail] = await kingdomMail(kingdomA.id);
    const [loserMail] = await kingdomMail(kingdomB.id);
    expect(winnerMail).toBeDefined();
    expect(loserMail).toBeDefined();

    expect(winnerMail!.category).toBe("war");
    expect(winnerMail!.title).toContain("Victory");
    expect(loserMail!.title).toContain("Defeat");
    expect(winnerMail!.body).toContain(kingdomB.name);

    const winnerPayload = winnerMail!.payload as any;
    expect(winnerPayload.kind).toBe("battle_report");
    expect(winnerPayload.battleId).toBe(battleId);
    expect(winnerPayload.marchId).toBe(bigMarch);
    expect(winnerPayload.armies).toHaveLength(2);

    const loserPayload = loserMail!.payload as any;
    const loserSummary = loserPayload.armies.find(
      (summary: any) => summary.marchId === smallMarch,
    );
    expect(loserSummary.won).toBe(false);
    expect(loserSummary.deaths).toBe(2);
    expect(loserSummary.wounded).toBe(8);
    expect(loserSummary.powerBefore).toBeGreaterThan(0);
    expect(loserSummary.powerAfter).toBe(0);
    expect(loserSummary.kingdomName).toBe(kingdomB.name);
    expect(loserSummary.commanders).toEqual([]);
    expect(loserSummary.troopGroups[0].dead).toBe(2);

    const [ownerB] = await testDb
      .select({ username: players.username })
      .from(players)
      .where(eq(players.id, kingdomB.playerId));
    expect(loserSummary.ownerName).toBe(ownerB!.username);
    expect(winnerMail!.body).toContain(ownerB!.username);

    const winnerSummary = winnerPayload.armies.find(
      (summary: any) => summary.marchId === bigMarch,
    );
    expect(winnerSummary.won).toBe(true);
    expect(winnerSummary.kills).toBe(2);
    expect(winnerSummary.woundedDealt).toBe(8);
    expect(winnerSummary.powerAfter).toBe(winnerSummary.powerBefore);
  });

  it("mails the march owner after an npc fight, naming the npc", async () => {
    const kingdom = await createKingdom();
    const spot = randomFarPosition();
    const march = await createMarch(kingdom.id, 1000, spot);
    const npcId = await createNpc(10, { x: spot.x + 2, y: spot.y });

    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    await runBattleTick(battleId);

    const [reportMail] = await kingdomMail(kingdom.id);
    expect(reportMail).toBeDefined();
    expect(reportMail!.category).toBe("war");
    expect(reportMail!.body).toContain("Test Barbarians");

    const payload = reportMail!.payload as any;
    const npcSummary = payload.armies.find(
      (summary: any) => summary.npcId === npcId,
    );
    expect(npcSummary.npcName).toBe("Test Barbarians");
    expect(npcSummary.won).toBe(false);
  });

  it("separates allies from enemies when two marches of one kingdom gang up", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const firstMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const secondMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const targetMarch = await createMarch(kingdomB.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: firstMarch,
      defenderMarchId: targetMarch,
    }))!;
    await engageMarchWithMarch({
      attackerMarchId: secondMarch,
      defenderMarchId: targetMarch,
    });
    await runBattleTick(battleId);

    const allyMails = await kingdomMail(kingdomA.id);
    expect(allyMails).toHaveLength(2);
    for (const reportMail of allyMails) {
      expect(reportMail.body).toContain(`Fighting alongside: ${kingdomA.name}`);
      expect(reportMail.body).toContain(`against ${kingdomB.name}`);
    }

    const [defenderMail] = await kingdomMail(kingdomB.id);
    expect(defenderMail!.body).not.toContain("Fighting alongside");
    const defenderPayload = defenderMail!.payload as any;
    const enemySummaries = defenderPayload.armies.filter(
      (summary: any) => summary.kingdomId === kingdomA.id,
    );
    expect(enemySummaries).toHaveLength(2);
  });

  it("releases every march even when one end-of-battle write throws", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const bigMarch = await createMarch(kingdomA.id, 1000, ORIGIN);
    const smallMarch = await createMarch(kingdomB.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: bigMarch,
      defenderMarchId: smallMarch,
    }))!;

    const realUpdate = testDb.update.bind(testDb);
    let thrown = false;
    const updateSpy = vi.spyOn(testDb, "update").mockImplementation(((
      table: Parameters<typeof realUpdate>[0],
    ) => {
      if (
        !thrown &&
        table === marches &&
        getBattleState(battleId) === undefined
      ) {
        thrown = true;
        throw new Error("simulated db outage");
      }
      return realUpdate(table);
    }) as typeof testDb.update);
    try {
      await runBattleTick(battleId);
    } finally {
      updateSpy.mockRestore();
    }

    expect(thrown).toBe(true);
    expect(getBattleState(battleId)).toBeUndefined();
    expect(findBattleIdByParticipant(bigMarch)).toBeUndefined();
    expect(findBattleIdByParticipant(smallMarch)).toBeUndefined();
    expect(await marchStatus(bigMarch)).not.toBe("battling");
    expect(await marchStatus(smallMarch)).not.toBe("battling");
  });

  it("sends no mail when a battle is aborted", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    await runBattleTick(battleId);
    await abortBattle(battleId);

    expect(await kingdomMail(kingdomA.id)).toHaveLength(0);
    expect(await kingdomMail(kingdomB.id)).toHaveLength(0);
  });
});

describe("march vs npc", () => {
  it("kills the npc, marks it defeated, and releases the march", async () => {
    const kingdom = await createKingdom();
    const spot = randomFarPosition();
    const march = await createMarch(kingdom.id, 1000, spot);
    const npcId = await createNpc(10, { x: spot.x + 2, y: spot.y });

    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    expect(battleId).toBeTruthy();

    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    const [npcRow] = await testDb
      .select({ status: npcs.status })
      .from(npcs)
      .where(eq(npcs.id, npcId));
    expect(npcRow!.status).toBe("defeated");
    expect(await marchStatus(march)).toBe("holding");
    expect(findBattleIdByParticipant(march)).toBeUndefined();
  });
});

describe("dev crit override", () => {
  it("forces the kingdom's live armies and its next marches, until cleared", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const armyOf = (marchId: string) =>
      getBattleState(battleId)!.armies.find((army) => army.id === marchId)!;

    try {
      const updated = setKingdomRollOverride(kingdomA.id, {
        critChance: 1,
        critDamage: 3,
      });
      expect(updated).toBe(1);
      expect(effectiveRolls(armyOf(marchA), Date.now()).critChance).toBe(1);
      expect(effectiveRolls(armyOf(marchA), Date.now()).critDamage).toBe(3);
      expect(armyOf(marchB).rollOverrides).toBeUndefined();

      const lateMarch = await createMarch(kingdomA.id, 100, ORIGIN);
      await engageMarchWithMarch({
        attackerMarchId: lateMarch,
        defenderMarchId: marchB,
      });
      expect(effectiveRolls(armyOf(lateMarch), Date.now()).critChance).toBe(1);
      expect(effectiveRolls(armyOf(lateMarch), Date.now()).critDamage).toBe(3);
    } finally {
      setKingdomRollOverride(kingdomA.id, null);
    }

    const freshMarch = await createMarch(kingdomA.id, 100, ORIGIN);
    await engageMarchWithMarch({
      attackerMarchId: freshMarch,
      defenderMarchId: marchB,
    });
    expect(armyOf(freshMarch).rollOverrides).toBeUndefined();
  });
});

describe("manual skill casting", () => {
  async function battleWithDefiance() {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;
    const caster = getBattleState(battleId)!.armies.find(
      (army) => army.id === marchA,
    )!;
    caster.skills = [equippedFixture("The Leper King's Defiance")];
    return { kingdomA, kingdomB, marchA, marchB, battleId, caster };
  }

  it("casts only after the player asks, then spends the rage", async () => {
    const { kingdomA, marchA, battleId, caster } = await battleWithDefiance();
    const castSpy = vi.spyOn(roomRegistry, "broadcastBattleSkillsCast");
    caster.rage = BATTLE_CONFIG.RAGE_MAX;

    await runBattleTick(battleId);
    expect(castSpy).not.toHaveBeenCalled();

    expect(requestSkillCast(kingdomA.id, marchA)).toEqual({
      ok: true,
      skillId: caster.skills[0]!.skillId,
    });
    await runBattleTick(battleId);

    expect(castSpy).toHaveBeenCalledTimes(1);
    expect(castSpy.mock.calls[0]![1][0]!.combatantId).toBe(marchA);
    expect(caster.rage).toBeLessThan(BATTLE_CONFIG.RAGE_MAX);

    castSpy.mockRestore();
    await abortBattle(battleId);
  });

  it("refuses a cast without enough rage", async () => {
    const { kingdomA, marchA, battleId, caster } = await battleWithDefiance();
    caster.rage = 999;

    expect(requestSkillCast(kingdomA.id, marchA)).toEqual({
      ok: false,
      error: "NOT_ENOUGH_RAGE",
    });
    expect(caster.pendingCastSkillId ?? null).toBeNull();

    await abortBattle(battleId);
  });

  it("refuses someone else's march", async () => {
    const { kingdomB, marchA, battleId, caster } = await battleWithDefiance();
    caster.rage = BATTLE_CONFIG.RAGE_MAX;

    expect(requestSkillCast(kingdomB.id, marchA)).toEqual({
      ok: false,
      error: "NOT_YOUR_MARCH",
    });

    await abortBattle(battleId);
  });

  it("refuses a skill the march doesn't have", async () => {
    const { kingdomA, marchA, battleId, caster } = await battleWithDefiance();
    caster.rage = BATTLE_CONFIG.RAGE_MAX;

    expect(requestSkillCast(kingdomA.id, marchA, "not-a-skill")).toEqual({
      ok: false,
      error: "SKILL_NOT_FOUND",
    });

    await abortBattle(battleId);
  });

  it("refuses while silenced", async () => {
    const { kingdomA, marchA, battleId, caster } = await battleWithDefiance();
    caster.rage = BATTLE_CONFIG.RAGE_MAX;
    applyStatus(caster, "silence", 5);

    expect(requestSkillCast(kingdomA.id, marchA)).toEqual({
      ok: false,
      error: "SILENCED",
    });

    await abortBattle(battleId);
  });

  it("refuses a march that isn't fighting", async () => {
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 100, ORIGIN);

    expect(requestSkillCast(kingdom.id, march)).toEqual({
      ok: false,
      error: "NOT_IN_BATTLE",
    });
  });
});

describe("allies", () => {
  it("never start a battle with each other", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    await allyKingdoms(kingdomA, kingdomB);
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);

    const battleId = await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    });

    expect(battleId).toBeNull();
    expect(findBattleIdByParticipant(marchA)).toBeUndefined();
  });

  it("fight a shared enemy side by side, without hitting each other", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const enemy = await createKingdom();
    await allyKingdoms(kingdomA, kingdomB);
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const enemyMarch = await createMarch(enemy.id, 300, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: enemyMarch,
    }))!;
    expect(
      await engageMarchWithMarch({
        attackerMarchId: marchB,
        defenderMarchId: enemyMarch,
      }),
    ).toBe(battleId);

    const state = getBattleState(battleId)!;
    expect(state.engagements.get(marchA)?.has(marchB) ?? false).toBe(false);
    expect(state.engagements.get(enemyMarch)?.has(marchB)).toBe(true);

    await abortBattle(battleId);
  });
});

describe("allying mid-battle", () => {
  const alliances = new AllianceService(testDb as any);

  it("stops the fight between two kingdoms the moment they ally", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const marchA = await createMarch(kingdomA.id, 100, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 100, ORIGIN);
    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: marchB,
    }))!;

    const alliance = await alliances.createAlliance({
      leaderPlayerId: kingdomA.playerId!,
      name: `Midfight ${Date.now()}`.slice(0, 64),
      tag: `M${Date.now() % 10000}`,
      description: "",
      language: "EN-US",
      joinType: "open",
    });
    await alliances.joinAlliance({
      allianceId: alliance.id,
      playerId: kingdomB.playerId!,
    });

    const state = getBattleState(battleId);
    expect(state?.engagements.get(marchA)?.has(marchB) ?? false).toBe(false);

    const before = await marchTroopCounts(marchB);
    await runBattleTick(battleId);
    expect(getBattleState(battleId)).toBeUndefined();
    expect(await marchTroopCounts(marchB)).toEqual(before);
  });
});

describe("arriving at a kingdom that became an ally", () => {
  it("holds without its target, so no siege can start", async () => {
    const attacker = await createKingdom();
    const target = await createKingdom();
    const march = await createMarch(attacker.id, 100, ORIGIN);
    await testDb
      .update(marches)
      .set({ status: "marching", targetKingdomId: target.id })
      .where(eq(marches.id, march));
    await allyKingdoms(attacker, target);

    await handleMarchArrival(march);

    const [row] = await testDb
      .select({
        status: marches.status,
        targetKingdomId: marches.targetKingdomId,
      })
      .from(marches)
      .where(eq(marches.id, march));
    expect(row).toEqual({ status: "holding", targetKingdomId: null });
  });

  it("keeps the target of a kingdom that isn't allied", async () => {
    const attacker = await createKingdom();
    const target = await createKingdom();
    const march = await createMarch(attacker.id, 100, ORIGIN);
    await testDb
      .update(marches)
      .set({ status: "marching", targetKingdomId: target.id })
      .where(eq(marches.id, march));

    await handleMarchArrival(march);

    const [row] = await testDb
      .select({ targetKingdomId: marches.targetKingdomId })
      .from(marches)
      .where(eq(marches.id, march));
    expect(row!.targetKingdomId).toBe(target.id);
  });
});

describe("npc loot", () => {
  const farAway = () => ({
    x: 50_000 + Math.floor(Math.random() * 1_000_000),
    y: 50_000 + Math.floor(Math.random() * 1_000_000),
  });

  async function medals(kingdomId: string, itemId: string): Promise<number> {
    const [row] = await testDb
      .select({ quantity: kingdomInventory.quantity })
      .from(kingdomInventory)
      .where(
        and(
          eq(kingdomInventory.kingdomId, kingdomId),
          eq(kingdomInventory.itemId, itemId),
        ),
      );
    return row?.quantity ?? 0;
  }

  it("drops a resource chest for the kingdom that killed the npc", async () => {
    const medal = await createItem({
      key: npcLootItemKey(1),
      type: "medal",
      effect: null,
    });
    const kingdom = await createKingdom();
    const spot = randomFarPosition();
    const march = await createMarch(kingdom.id, 1000, spot);
    const npcId = await createNpc(10, { x: spot.x + 2, y: spot.y }, 1.6);
    const inventorySpy = vi.spyOn(roomRegistry, "sendInventoryChanged");

    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(await medals(kingdom.id, medal.id)).toBe(npcLootQuantity(1.6));
    expect(inventorySpy).toHaveBeenCalledWith(kingdom.playerId);
    inventorySpy.mockRestore();
  });

  it("gives the whole drop to the kingdom that dealt the most damage", async () => {
    const medal = await createItem({
      key: npcLootItemKey(1),
      type: "medal",
      effect: null,
    });
    const heavyHitter = await createKingdom();
    const finisher = await createKingdom();
    const position = farAway();
    const heavyMarch = await createMarch(heavyHitter.id, 1000, position);
    const lightMarch = await createMarch(finisher.id, 50, position);
    const npcId = await createNpc(400, position);

    const battleId = (await engageMarchWithNpc({
      marchId: heavyMarch,
      npcId,
    }))!;
    await engageMarchWithNpc({ marchId: lightMarch, npcId });
    for (let turn = 0; turn < 400 && getBattleState(battleId); turn++) {
      await runBattleTick(battleId);
    }

    expect(getBattleState(battleId)).toBeUndefined();
    expect(await medals(heavyHitter.id, medal.id)).toBe(npcLootQuantity(1));
    expect(await medals(finisher.id, medal.id)).toBe(0);
  });

  it("drops nothing while the npc is still standing", async () => {
    const medal = await createItem({
      key: npcLootItemKey(1),
      type: "medal",
      effect: null,
    });
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 10, ORIGIN);
    const npcId = await createNpc(5000, farAway());

    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    await runBattleTick(battleId);

    expect(await medals(kingdom.id, medal.id)).toBe(0);
    await abortBattle(battleId);
  });
});

describe("npcLootQuantity", () => {
  it("scales the base drop by the loot multiplier, at least 1", () => {
    expect(npcLootQuantity(1)).toBe(NPC_KILL_LOOT.quantity);
    expect(npcLootQuantity(2.5)).toBe(Math.round(NPC_KILL_LOOT.quantity * 2.5));
    expect(npcLootQuantity(0.1)).toBe(1);
  });

  it("drops nothing at a multiplier of 0 (the training dummy)", () => {
    expect(npcLootQuantity(0)).toBe(0);
  });
});

function randomFarPosition(): { x: number; y: number } {
  return {
    x: 50_000 + Math.floor(Math.random() * 1_000_000),
    y: 50_000 + Math.floor(Math.random() * 1_000_000),
  };
}

describe("follow tick contact", () => {
  it("leaves a chaser that caught its target fighting, not holding", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const position = randomFarPosition();
    const target = await createMarch(kingdomB.id, 500, position);
    const chaser = await createMarch(kingdomA.id, 500, position);
    await testDb
      .update(marches)
      .set({ status: "marching", followMarchId: target })
      .where(eq(marches.id, chaser));

    await runFollowTick();

    const battleId = findBattleIdByParticipant(chaser);
    expect(battleId).toBeDefined();
    expect(await marchStatus(chaser)).toBe("battling");
    const [chaserRow] = await testDb
      .select({ followMarchId: marches.followMarchId })
      .from(marches)
      .where(eq(marches.id, chaser));
    expect(chaserRow!.followMarchId).toBeNull();

    await abortBattle(battleId!);
    expect(await marchStatus(chaser)).toBe("holding");
  });
});

describe("npc wounds", () => {
  it("heals an npc to full the moment its fight ends without killing it", async () => {
    const kingdom = await createKingdom();
    const position = randomFarPosition();
    const march = await createMarch(kingdom.id, 500, position);
    const npcId = await createNpc(500, position);

    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    await runBattleTick(battleId);
    const woundedNpc = getBattleState(battleId)!.armies.find(
      (army) => army.npcId === npcId,
    )!;
    expect(woundedNpc.troopGroups[0]!.healthyCount).toBeLessThan(500);

    await testDb
      .update(marches)
      .set({
        startX: position.x + 500,
        startY: position.y + 500,
        endX: position.x + 500,
        endY: position.y + 500,
      })
      .where(eq(marches.id, march));
    await runBattleTick(battleId);
    expect(getBattleState(battleId)).toBeUndefined();

    await testDb
      .update(marches)
      .set({
        startX: position.x,
        startY: position.y,
        endX: position.x,
        endY: position.y,
      })
      .where(eq(marches.id, march));
    const rematchId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    const rematchNpc = getBattleState(rematchId)!.armies.find(
      (army) => army.npcId === npcId,
    )!;
    expect(rematchNpc.troopGroups[0]!.healthyCount).toBe(500);
    await abortBattle(rematchId);
  });

  it("refuses to fight an npc that is already defeated", async () => {
    const kingdom = await createKingdom();
    const position = randomFarPosition();
    const march = await createMarch(kingdom.id, 100, position);
    const npcId = await createNpc(10, position);
    await testDb
      .update(npcs)
      .set({ status: "defeated", defeatedAt: new Date() })
      .where(eq(npcs.id, npcId));

    expect(await engageMarchWithNpc({ marchId: march, npcId })).toBeNull();
    expect(findBattleIdByParticipant(march)).toBeUndefined();
  });
});

describe("a defender caught mid-march", () => {
  it("gets its arrival timer back when the fight ends", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const position = randomFarPosition();
    const attacker = await createMarch(kingdomA.id, 500, position);
    const defender = await createMarch(kingdomB.id, 500, position);
    const arrivesAt = new Date(Date.now() + 60_000);
    await testDb
      .update(marches)
      .set({ status: "marching", arrivesAt })
      .where(eq(marches.id, defender));

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: attacker,
      defenderMarchId: defender,
    }))!;
    vi.mocked(scheduleMarchArrival).mockClear();

    await testDb
      .update(marches)
      .set({
        startX: position.x + 500,
        startY: position.y + 500,
        endX: position.x + 500,
        endY: position.y + 500,
      })
      .where(eq(marches.id, attacker));
    await runBattleTick(battleId);

    expect(getBattleState(battleId)).toBeUndefined();
    expect(await marchStatus(defender)).toBe("marching");
    expect(vi.mocked(scheduleMarchArrival)).toHaveBeenCalledWith(
      defender,
      arrivesAt,
    );
  });
});

describe("battle report mail between allied kingdoms", () => {
  it("lists an allied kingdom's army alongside you, not against you", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const enemy = await createKingdom();
    await allyKingdoms(kingdomA, kingdomB);
    const marchA = await createMarch(kingdomA.id, 1000, ORIGIN);
    const marchB = await createMarch(kingdomB.id, 1000, ORIGIN);
    const enemyMarch = await createMarch(enemy.id, 10, ORIGIN);

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: marchA,
      defenderMarchId: enemyMarch,
    }))!;
    await engageMarchWithMarch({
      attackerMarchId: marchB,
      defenderMarchId: enemyMarch,
    });
    await runBattleTick(battleId);

    const [reportMail] = await testDb
      .select()
      .from(mail)
      .where(eq(mail.recipientKingdomId, kingdomA.id));
    expect(reportMail!.body).toContain(`Fighting alongside: ${kingdomB.name}`);
    expect(reportMail!.body).toContain(`against ${enemy.name}`);
    expect(reportMail!.body).not.toContain(`against ${kingdomB.name}`);
  });
});

describe("resetInterruptedBattles", () => {
  it("frees armies left fighting by a restart", async () => {
    const kingdom = await createKingdom();
    const parked = await createMarch(kingdom.id, 10, randomFarPosition());
    const enRoute = await createMarch(kingdom.id, 10, randomFarPosition());
    await testDb
      .update(marches)
      .set({ status: "battling" })
      .where(eq(marches.id, parked));
    await testDb
      .update(marches)
      .set({ status: "battling", arrivesAt: new Date(Date.now() + 60_000) })
      .where(eq(marches.id, enRoute));
    const npcId = await createNpc(10, randomFarPosition());
    await testDb
      .update(npcs)
      .set({ status: "engaging" })
      .where(eq(npcs.id, npcId));

    await resetInterruptedBattles();

    expect(await marchStatus(parked)).toBe("holding");
    expect(await marchStatus(enRoute)).toBe("marching");
    const [npcRow] = await testDb
      .select({ status: npcs.status })
      .from(npcs)
      .where(eq(npcs.id, npcId));
    expect(npcRow!.status).toBe("idle");
  });
});

describe("march writes racing a return home", () => {
  async function kingdomTroopCount(kingdomId: string): Promise<number> {
    const [row] = await testDb
      .select({ count: kingdomTroops.count })
      .from(kingdomTroops)
      .where(
        and(
          eq(kingdomTroops.kingdomId, kingdomId),
          eq(kingdomTroops.troopId, troopId),
        ),
      );
    return row?.count ?? 0;
  }

  async function marchRow(marchId: string) {
    const [row] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, marchId));
    return row!;
  }

  it("a move that read the march before it got home cannot revive it", async () => {
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 40, randomFarPosition());
    await testDb
      .update(marches)
      .set({ status: "returning", returnsAt: new Date() })
      .where(eq(marches.id, march));
    const staleSnapshot = await marchRow(march);

    await handleMarchReturn(march);
    expect(await marchStatus(march)).toBe("arrived");
    expect(await kingdomTroopCount(kingdom.id)).toBe(40);

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(staleSnapshot as any);
    await expect(
      new MarchService(testDb).moveMarch({
        marchId: march,
        kingdomId: kingdom.id,
        playerId: kingdom.playerId!,
        endX: staleSnapshot.endX + 50,
        endY: staleSnapshot.endY + 50,
      }),
    ).rejects.toThrow("INVALID_STATUS");
    findMarch.mockRestore();

    expect(await marchStatus(march)).toBe("arrived");
  });

  it("a return that read the march before it was moved credits nothing", async () => {
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 40, randomFarPosition());
    await testDb
      .update(marches)
      .set({ status: "returning", returnsAt: new Date() })
      .where(eq(marches.id, march));
    const staleSnapshot = await marchRow(march);

    await new MarchService(testDb).moveMarch({
      marchId: march,
      kingdomId: kingdom.id,
      playerId: kingdom.playerId!,
      endX: staleSnapshot.endX + 50,
      endY: staleSnapshot.endY + 50,
    });
    expect(await marchStatus(march)).toBe("marching");

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(staleSnapshot as any);
    await handleMarchReturn(march);
    findMarch.mockRestore();

    expect(await marchStatus(march)).toBe("marching");
    expect(await kingdomTroopCount(kingdom.id)).toBe(0);
  });
});

describe("review regressions", () => {
  it("never pulls a march that already arrived home into a fight", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const position = randomFarPosition();
    const arrived = await createMarch(kingdomA.id, 100, position);
    const enemy = await createMarch(kingdomB.id, 100, position);
    await testDb
      .update(marches)
      .set({ status: "arrived" })
      .where(eq(marches.id, arrived));

    expect(
      await engageMarchWithMarch({
        attackerMarchId: enemy,
        defenderMarchId: arrived,
      }),
    ).toBeNull();
    expect(await marchStatus(arrived)).toBe("arrived");
    expect(await marchStatus(enemy)).toBe("holding");
    expect(findBattleIdByParticipant(enemy)).toBeUndefined();
  });

  it("gives a returning march caught in a fight its return timer back", async () => {
    const kingdomA = await createKingdom();
    const kingdomB = await createKingdom();
    const position = randomFarPosition();
    const attacker = await createMarch(kingdomA.id, 500, position);
    const returning = await createMarch(kingdomB.id, 500, position);
    const returnsAt = new Date(Date.now() + 60_000);
    await testDb
      .update(marches)
      .set({ status: "returning", arrivesAt: returnsAt, returnsAt })
      .where(eq(marches.id, returning));

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: attacker,
      defenderMarchId: returning,
    }))!;
    vi.mocked(scheduleMarchReturn).mockClear();
    await abortBattle(battleId);

    expect(await marchStatus(returning)).toBe("returning");
    expect(vi.mocked(scheduleMarchReturn)).toHaveBeenCalledWith(
      returning,
      returnsAt,
    );
  });

  it("resets a returning march left fighting by a restart to returning", async () => {
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 10, randomFarPosition());
    await testDb
      .update(marches)
      .set({ status: "battling", returnsAt: new Date(Date.now() + 60_000) })
      .where(eq(marches.id, march));

    await resetInterruptedBattles();

    expect(await marchStatus(march)).toBe("returning");
  });

  it("keeps two troops of one type on an npc as separate counts", async () => {
    const [baseTroop] = await testDb
      .select()
      .from(troops)
      .where(eq(troops.id, troopId));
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
    const [secondTroop] = await testDb
      .insert(troops)
      .values({
        name: "Test Veteran",
        faction: baseTroop!.faction,
        type: baseTroop!.type,
        tier: 1_000 + ++fixtureSeq,
        troopStatsId: stats!.id,
      })
      .returning();
    const npcId = await createNpc(100, randomFarPosition());
    const [npcRow] = await testDb
      .select({ npcDefinitionId: npcs.npcDefinitionId })
      .from(npcs)
      .where(eq(npcs.id, npcId));
    await testDb.insert(npcDefinitionTroops).values({
      npcDefinitionId: npcRow!.npcDefinitionId,
      troopId: secondTroop!.id,
      count: 50,
    });

    const kingdom = await createKingdom();
    const [position] = await testDb
      .select({ x: npcs.mapX, y: npcs.mapY })
      .from(npcs)
      .where(eq(npcs.id, npcId));
    const march = await createMarch(kingdom.id, 100, position!);
    const battleId = (await engageMarchWithNpc({ marchId: march, npcId }))!;
    const npcArmy = getBattleState(battleId)!.armies.find(
      (army) => army.npcId === npcId,
    )!;
    const healthyByTroop = new Map(
      npcArmy.troopGroups.map((group) => [group.troopId, group.healthyCount]),
    );
    expect(healthyByTroop.get(troopId)).toBe(100);
    expect(healthyByTroop.get(secondTroop!.id)).toBe(50);
    await abortBattle(battleId);
  });

  it("retries a recall whose first read lost a race", async () => {
    const kingdom = await createKingdom();
    const march = await createMarch(kingdom.id, 40, randomFarPosition());
    const staleSnapshot = await (async () => {
      const [row] = await testDb
        .select()
        .from(marches)
        .where(eq(marches.id, march));
      return { ...row!, departedAt: new Date(row!.departedAt.getTime() - 1) };
    })();

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(staleSnapshot as any);
    await new MarchService(testDb).recallMarch({
      kingdomId: kingdom.id,
      marchId: march,
      playerId: kingdom.playerId!,
    });
    findMarch.mockRestore();

    expect(await marchStatus(march)).toBe("returning");
  });
});
