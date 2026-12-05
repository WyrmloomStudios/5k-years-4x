import { describe, expect, it } from "vitest";
import {
  attributeCombatBonuses,
  NEUTRAL_ATTRIBUTE_BONUSES,
} from "./combat-stats.js";
import { renderChronicle } from "./battle-chronicle.js";
import { statPercent } from "./battle-skills.js";
import {
  combatSpeedMultiplier,
  registerMomentum,
  steerMomentum,
} from "./combat-speed.js";
import { BATTLE_CONFIG, DAMAGE_VARIANCE } from "../config/battle.config.js";
import {
  addDotStack,
  addEngagement,
  attributeDamageMultiplier,
  applyCasualties,
  applyHealing,
  applyStatus,
  areHostile,
  BattleState,
  castReadySkills,
  chargePayloadOf,
  outsideFrontArc,
  refreshMomentum,
  resolveChargeStrikes,
  cleanseArmy,
  computeTurnDamage,
  drainTurnAttacks,
  effectiveRolls,
  maxTurnsPerBattle,
  edgeKey,
  announceGatedPassives,
  fireCombatTriggers,
  guaranteedCritRolls,
  hasActiveStatus,
  newTurnDamageLedger,
  NEUTRAL_ROLLS,
  isPracticeBattle,
  powerDestroyedBy,
  damageShare,
  restoreInvulnerableArmy,
  tickDots,
  type BattleArmy,
  type CombatRollStats,
  type EngagementGraph,
  type PairDamage,
  type RandomSource,
  resolveSwingCrit,
  topDamageKingdom,
} from "./battle.service.js";
import { equippedFixture } from "../test/skill-fixtures.js";
import type { EquippedSkill } from "./skill-effect.js";
import type { SkillEffect, TroopTypeStat } from "../db/schema.js";
import {
  damage,
  linear,
  rage,
  shield,
  table,
} from "../db/seeds/skill-effect.builders.js";
import { addModifier, resolveAmount, statMultiplier } from "./battle-skills.js";
import {
  attackSpeedBonusFrom,
  resolveAttacksPerSecond,
  NEUTRAL_ATTACKS_PER_SECOND,
} from "./combat-stats.js";

let armySeq = 0;

const ZERO_TROOP_ROLLS: CombatRollStats = {
  hitChance: 0,
  evasionChance: 0,
  blockChance: 0,
  critChance: 0,
  critDamage: 0,
};

function makeArmy(overrides: {
  healthyCount: number;
  kingdomId?: string;
  npcId?: string;
  attack?: number;
  defense?: number;
  health?: number;
  type?: string;
  id?: string;
  statuses?: BattleArmy["statuses"];
  skills?: BattleArmy["skills"];
  modifiers?: BattleArmy["modifiers"];
  invulnerable?: boolean;
  harmless?: boolean;
  eliminated?: boolean;
  attacksPerSecond?: number;
}): BattleArmy {
  const armyId = overrides.id ?? `army_${++armySeq}`;
  const army: BattleArmy = {
    id: armyId,
    troopGroups: [
      {
        troopId: `troop_${armyId}`,
        name: "Test Troops",
        type: overrides.type ?? "infantry",
        faction: "orc",
        tier: 1,
        attack: overrides.attack ?? 10,
        defense: overrides.defense ?? 10,
        health: overrides.health ?? 100,
        power: 1,
        attackRange: 1,
        healthyCount: overrides.healthyCount,
        woundedCount: 0,
        damageCarry: 0,
        healCarry: 0,
        startingHealthyCount: overrides.healthyCount,
        startingWoundedCount: 0,
        rolls: { ...ZERO_TROOP_ROLLS },
      },
    ],
    rolls: { ...NEUTRAL_ROLLS, hitChance: 1, critDamage: 1 },
    statuses: overrides.statuses ?? [],
    skills: overrides.skills ?? [],
    modifiers: overrides.modifiers ?? [],
    invulnerable: overrides.invulnerable ?? false,
    harmless: overrides.harmless ?? false,
    eliminated: overrides.eliminated ?? false,
    disengaged: false,
    troopsDirty: false,
    killsDealt: 0,
    woundedDealt: 0,
    rage: 0,
    attacksPerSecond: overrides.attacksPerSecond ?? NEUTRAL_ATTACKS_PER_SECOND,
    attackSpeedMultiplier: 1,
    attackCredit: 0,
    standoffRadius: 1,
  };
  if (overrides.npcId) {
    army.npcId = overrides.npcId;
  } else {
    army.marchId = armyId;
    army.kingdomId = overrides.kingdomId ?? `kingdom_${armyId}`;
  }
  return army;
}

function sequenceRandom(values: number[]): RandomSource {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 1;
}

function makeGraph(edges: Array<[string, string]>): EngagementGraph {
  const graph: EngagementGraph = new Map();
  for (const [firstArmyId, secondArmyId] of edges) {
    addEngagement(graph, firstArmyId, secondArmyId);
  }
  return graph;
}

function pairDamage(
  pairs: PairDamage[],
  fromArmyId: string,
  toArmyId: string,
): number | undefined {
  return pairs.find(
    (pair) => pair.fromArmyId === fromArmyId && pair.toArmyId === toArmyId,
  )?.damage;
}

describe("areHostile", () => {
  it("marches of different kingdoms are hostile", () => {
    const first = makeArmy({ healthyCount: 10, kingdomId: "A" });
    const second = makeArmy({ healthyCount: 10, kingdomId: "B" });
    expect(areHostile(first, second)).toBe(true);
  });

  it("marches of the same kingdom are never hostile", () => {
    const first = makeArmy({ healthyCount: 10, kingdomId: "A" });
    const second = makeArmy({ healthyCount: 10, kingdomId: "A" });
    expect(areHostile(first, second)).toBe(false);
  });

  it("NPCs are hostile to everything (but not themselves)", () => {
    const npc = makeArmy({ healthyCount: 10, npcId: "npc_1", id: "npc_1" });
    const march = makeArmy({ healthyCount: 10, kingdomId: "A" });
    expect(areHostile(npc, march)).toBe(true);
    expect(areHostile(march, npc)).toBe(true);
    expect(areHostile(npc, npc)).toBe(false);
  });
});

describe("damage variance", () => {
  function withVariance<T>(swing: number, skill: number, run: () => T): T {
    const previous = { ...DAMAGE_VARIANCE };
    DAMAGE_VARIANCE.swing = swing;
    DAMAGE_VARIANCE.skill = skill;
    try {
      return run();
    } finally {
      DAMAGE_VARIANCE.swing = previous.swing;
      DAMAGE_VARIANCE.skill = previous.skill;
    }
  }

  it("rolls each swing uniformly inside the band around the mean", () => {
    const armyA = makeArmy({ id: "a", kingdomId: "X", healthyCount: 100 });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["a", "b"]]);
    const rolls = [0, 0.5, 1];
    let index = 0;
    const random = () => rolls[index++ % rolls.length]!;

    const pairs = withVariance(0.2, 0, () =>
      computeTurnDamage(
        [armyA, armyB],
        graph,
        Date.now(),
        () => 1,
        (armyId) => (armyId === "a" ? 3 : 0),
        random,
      ),
    );

    const swings = pairs.find((pair) => pair.fromArmyId === "a")!.swings;
    expect(swings.map((swing) => swing.damage)).toEqual([100, 125, 150]);
    expect(swings.map((swing) => swing.variance)).toEqual([0.8, 1, 1.2]);
  });

  it("consumes no random draw when the band is 0", () => {
    const armyA = makeArmy({ id: "a", kingdomId: "X", healthyCount: 100 });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["a", "b"]]);
    let draws = 0;
    const random = () => {
      draws += 1;
      return 0.5;
    };

    withVariance(0, 0, () =>
      computeTurnDamage(
        [armyA, armyB],
        graph,
        Date.now(),
        () => 1,
        () => 2,
        random,
      ),
    );

    expect(draws).toBe(0);
  });
});

describe("computeTurnDamage", () => {
  it("1v1: both armies damage each other along their edge", () => {
    const armyA = makeArmy({ id: "a", kingdomId: "X", healthyCount: 100 });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["a", "b"]]);

    const pairs = computeTurnDamage([armyA, armyB], graph, Date.now());

    expect(pairs).toHaveLength(2);
    expect(pairDamage(pairs, "a", "b")).toBe(125);
    expect(pairDamage(pairs, "b", "a")).toBe(125);
  });

  it("chain scenario: 1v2, 3 hits 1, 4 hits 3 — damage flows only along edges", () => {
    const army1 = makeArmy({ id: "1", kingdomId: "A", healthyCount: 100 });
    const army2 = makeArmy({ id: "2", kingdomId: "B", healthyCount: 100 });
    const army3 = makeArmy({ id: "3", kingdomId: "C", healthyCount: 100 });
    const army4 = makeArmy({ id: "4", kingdomId: "D", healthyCount: 100 });
    const graph = makeGraph([
      ["1", "2"],
      ["3", "1"],
      ["4", "3"],
    ]);

    const pairs = computeTurnDamage(
      [army1, army2, army3, army4],
      graph,
      Date.now(),
    );

    expect(pairDamage(pairs, "1", "2")).toBe(62);
    expect(pairDamage(pairs, "1", "3")).toBe(62);
    expect(pairDamage(pairs, "2", "1")).toBe(125);
    expect(pairDamage(pairs, "3", "1")).toBe(62);
    expect(pairDamage(pairs, "3", "4")).toBe(62);
    expect(pairDamage(pairs, "4", "3")).toBe(125);

    expect(pairDamage(pairs, "2", "3")).toBeUndefined();
    expect(pairDamage(pairs, "2", "4")).toBeUndefined();
    expect(pairDamage(pairs, "4", "1")).toBeUndefined();
    expect(pairDamage(pairs, "4", "2")).toBeUndefined();
    expect(pairDamage(pairs, "3", "2")).toBeUndefined();
    expect(pairs).toHaveLength(6);
  });

  it("hostile armies in the same battle without an edge never exchange damage", () => {
    const armyA = makeArmy({ id: "a", kingdomId: "X", healthyCount: 100 });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const bystander = makeArmy({
      id: "bystander",
      kingdomId: "Z",
      healthyCount: 100,
    });
    const graph = makeGraph([["a", "b"]]);

    const pairs = computeTurnDamage(
      [armyA, armyB, bystander],
      graph,
      Date.now(),
    );

    expect(pairs).toHaveLength(2);
    expect(
      pairs.every(
        (pair) =>
          pair.fromArmyId !== "bystander" && pair.toArmyId !== "bystander",
      ),
    ).toBe(true);
  });

  it("splits damage proportionally to opponents' healthy share", () => {
    const attacker = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 100 });
    const bigEnemy = makeArmy({
      id: "big",
      kingdomId: "Y",
      healthyCount: 300,
      defense: 0,
    });
    const smallEnemy = makeArmy({
      id: "small",
      kingdomId: "Y",
      healthyCount: 100,
      defense: 0,
    });
    const graph = makeGraph([
      ["atk", "big"],
      ["atk", "small"],
    ]);

    const pairs = computeTurnDamage(
      [attacker, bigEnemy, smallEnemy],
      graph,
      Date.now(),
    );

    expect(pairDamage(pairs, "atk", "big")).toBe(375);
    expect(pairDamage(pairs, "atk", "small")).toBe(125);
  });

  it("a stunned army deals nothing but still takes damage", () => {
    const now = Date.now();
    const stunned = makeArmy({
      id: "stunned",
      kingdomId: "X",
      healthyCount: 100,
      statuses: [{ status: "stun", expiresAt: now + 10_000 }],
    });
    const enemy = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["stunned", "b"]]);

    const pairs = computeTurnDamage([stunned, enemy], graph, now);

    expect(pairDamage(pairs, "stunned", "b")).toBeUndefined();
    expect(pairDamage(pairs, "b", "stunned")).toBe(125);
  });

  it("eliminated armies neither deal nor receive damage even with edges", () => {
    const dead = makeArmy({
      id: "dead",
      kingdomId: "X",
      healthyCount: 0,
      eliminated: true,
    });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["dead", "b"]]);

    const pairs = computeTurnDamage([dead, armyB], graph, Date.now());

    expect(pairs).toHaveLength(0);
  });
});

function attacksOverSeconds(army: BattleArmy, seconds: number): number {
  const turns = Math.round(seconds / BATTLE_CONFIG.TICK_SECONDS);
  let total = 0;
  for (let turn = 0; turn < turns; turn++) total += drainTurnAttacks(army);
  return total;
}

describe("attack cadence", () => {
  it("no agility swings at the base cadence", () => {
    expect(resolveAttacksPerSecond({ agility: 0 })).toBeCloseTo(
      BATTLE_CONFIG.ATTACKS_PER_SECOND_BASE,
    );
    expect(resolveAttacksPerSecond()).toBeCloseTo(NEUTRAL_ATTACKS_PER_SECOND);
  });

  it("agility buys cadence linearly with no ceiling", () => {
    const none = attackSpeedBonusFrom(0);
    const some = attackSpeedBonusFrom(10);
    const lots = attackSpeedBonusFrom(100);

    expect(none).toBe(0);
    expect(some).toBeCloseTo(10 * BATTLE_CONFIG.AGILITY_ATTACK_SPEED_PER_POINT);
    expect(lots).toBeCloseTo(
      100 * BATTLE_CONFIG.AGILITY_ATTACK_SPEED_PER_POINT,
    );
    expect(attackSpeedBonusFrom(110) - lots).toBeCloseTo(some - none);
    expect(attackSpeedBonusFrom(-5)).toBe(0);
  });

  it("only the hard clamp bounds attacks per second", () => {
    expect(resolveAttacksPerSecond({ agility: 1_000_000 })).toBe(
      BATTLE_CONFIG.ATTACKS_PER_SECOND_MAX,
    );
  });

  it("stat sources stack — gear agility and percent bonuses fold together", () => {
    const commanderOnly = resolveAttacksPerSecond({ agility: 8 });
    const withGear = resolveAttacksPerSecond(
      { agility: 8 },
      { agility: 2 },
      { attackSpeedPercent: 10 },
    );

    expect(withGear).toBeGreaterThan(commanderOnly);
    expect(withGear).toBeCloseTo(
      BATTLE_CONFIG.ATTACKS_PER_SECOND_BASE *
        (1 + attackSpeedBonusFrom(10)) *
        1.1,
    );
  });

  it("cadence is clamped at both ends", () => {
    expect(
      resolveAttacksPerSecond({ agility: 500, attackSpeedPercent: 1000 }),
    ).toBe(BATTLE_CONFIG.ATTACKS_PER_SECOND_MAX);
    expect(resolveAttacksPerSecond({ attackSpeedPercent: -100 })).toBe(
      BATTLE_CONFIG.ATTACKS_PER_SECOND_MIN,
    );
  });

  it("an army lands exactly its attacks per second, every second", () => {
    const fast = makeArmy({ healthyCount: 100, attacksPerSecond: 4 });
    const steady = makeArmy({ healthyCount: 100, attacksPerSecond: 1 });

    for (let second = 1; second <= 5; second++) {
      expect(attacksOverSeconds(fast, 1)).toBe(4);
      expect(attacksOverSeconds(steady, 1)).toBe(1);
    }
  });

  it("a slow army fights below one attack a second without losing any", () => {
    const slow = makeArmy({ healthyCount: 100, attacksPerSecond: 0.5 });

    expect(attacksOverSeconds(slow, 1)).toBe(0);
    expect(attacksOverSeconds(slow, 1)).toBe(1);
    expect(attacksOverSeconds(slow, 10)).toBe(5);
  });

  it("fractional cadence carries instead of rounding away", () => {
    const army = makeArmy({ healthyCount: 100, attacksPerSecond: 2.5 });

    expect(attacksOverSeconds(army, 10)).toBe(25);
  });

  it("cadence is per turn, so a late or early tick can't burst or starve it", () => {
    const army = makeArmy({ healthyCount: 100, attacksPerSecond: 2 });

    let total = 0;
    for (let turn = 0; turn < 10; turn++) total += drainTurnAttacks(army);

    expect(total).toBe(Math.round(2 * 10 * BATTLE_CONFIG.TICK_SECONDS));
  });

  it("damage scales linearly with attacks landed this turn", () => {
    const armyA = makeArmy({ id: "a", kingdomId: "X", healthyCount: 100 });
    const armyB = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["a", "b"]]);

    const doubled = computeTurnDamage(
      [armyA, armyB],
      graph,
      Date.now(),
      () => 1,
      (armyId) => (armyId === "a" ? 2 : 1),
    );

    expect(pairDamage(doubled, "a", "b")).toBe(250);
    expect(pairDamage(doubled, "b", "a")).toBe(125);
  });

  it("an army with nothing due deals no damage but still takes it", () => {
    const idle = makeArmy({ id: "idle", kingdomId: "X", healthyCount: 100 });
    const enemy = makeArmy({ id: "b", kingdomId: "Y", healthyCount: 100 });
    const graph = makeGraph([["idle", "b"]]);

    const pairs = computeTurnDamage(
      [idle, enemy],
      graph,
      Date.now(),
      () => 1,
      (armyId) => (armyId === "idle" ? 0 : 1),
    );

    expect(pairDamage(pairs, "idle", "b")).toBeUndefined();
    expect(pairDamage(pairs, "b", "idle")).toBe(125);
  });

  it("NPCs swing at the neutral cadence", () => {
    const npc = makeArmy({ healthyCount: 100, npcId: "npc_1", id: "npc_1" });
    expect(npc.attacksPerSecond).toBe(NEUTRAL_ATTACKS_PER_SECOND);
  });
});

describe("tick length invariance", () => {
  function withTickSeconds<T>(tickSeconds: number, run: () => T): T {
    const tunables = BATTLE_CONFIG as unknown as { TICK_SECONDS: number };
    const original = tunables.TICK_SECONDS;
    tunables.TICK_SECONDS = tickSeconds;
    try {
      return run();
    } finally {
      tunables.TICK_SECONDS = original;
    }
  }

  it("delivers the same attacks per second at any tick length", () => {
    const attacksAt = (tickSeconds: number) =>
      withTickSeconds(tickSeconds, () =>
        attacksOverSeconds(
          makeArmy({ healthyCount: 100, attacksPerSecond: 2.5 }),
          20,
        ),
      );

    expect(attacksAt(0.25)).toBe(50);
    expect(attacksAt(1)).toBe(50);
    expect(attacksAt(2)).toBe(50);
  });

  it("ramps stall fatigue on the same wall-clock schedule at any tick length", () => {
    const stalledSeconds = 10;
    const fatigueAt = (tickSeconds: number) =>
      withTickSeconds(tickSeconds, () => {
        const state = new BattleState();
        state.stalledTurnsByEdge.set(
          edgeKey("a", "b"),
          stalledSeconds / tickSeconds,
        );
        return state.edgeFatigueMultiplier("a", "b");
      });

    const expected =
      1 + stalledSeconds * BATTLE_CONFIG.STALL_FATIGUE_RAMP_PER_SECOND;
    expect(fatigueAt(0.25)).toBeCloseTo(expected);
    expect(fatigueAt(1)).toBeCloseTo(expected);
  });

  it("force-ends at the same wall-clock limit at any tick length", () => {
    for (const tickSeconds of [0.25, 1, 2]) {
      const turns = withTickSeconds(tickSeconds, maxTurnsPerBattle);
      expect(turns * tickSeconds).toBe(BATTLE_CONFIG.MAX_BATTLE_SECONDS);
    }
  });
});

function sumHealthy(army: BattleArmy): number {
  return army.troopGroups.reduce((sum, group) => sum + group.healthyCount, 0);
}

function simulateBattle(
  armies: BattleArmy[],
  edges: Array<[string, string]>,
  maxTurns: number,
): {
  resolvedTurnByEdge: Map<string, number>;
  stalledTurnsByEdge: Map<string, number>;
} {
  const armyById = new Map(armies.map((army) => [army.id, army]));
  const graph = makeGraph(edges);
  const stalledTurnsByEdge = new Map<string, number>();
  const resolvedTurnByEdge = new Map<string, number>();

  for (let turn = 1; turn <= maxTurns; turn++) {
    const pairs = computeTurnDamage(
      armies,
      graph,
      Date.now(),
      (attackerId, defenderId) =>
        1 +
        (stalledTurnsByEdge.get(edgeKey(attackerId, defenderId)) ?? 0) *
          BATTLE_CONFIG.STALL_FATIGUE_RAMP_PER_SECOND,
    );
    if (pairs.length === 0) {
      return { resolvedTurnByEdge, stalledTurnsByEdge };
    }
    const healthyBeforeByArmyId = new Map(
      armies.map((army) => [army.id, sumHealthy(army)]),
    );

    const incomingByArmyId = new Map<string, number>();
    for (const pair of pairs) {
      expect(
        pairs.filter((other) => other.toArmyId === pair.toArmyId),
      ).toHaveLength(1);
      incomingByArmyId.set(
        pair.toArmyId,
        (incomingByArmyId.get(pair.toArmyId) ?? 0) + pair.damage,
      );
    }
    const bodiesLostByEdge = new Map<string, number>();
    for (const [armyId, incomingDamage] of incomingByArmyId) {
      const result = applyCasualties(armyById.get(armyId)!, incomingDamage);
      const attackerPair = pairs.find((pair) => pair.toArmyId === armyId)!;
      const key = edgeKey(attackerPair.fromArmyId, armyId);
      bodiesLostByEdge.set(
        key,
        (bodiesLostByEdge.get(key) ?? 0) + result.totalDamageTaken,
      );
    }

    const activeEdgeKeys = new Set(
      pairs.map((pair) => edgeKey(pair.fromArmyId, pair.toArmyId)),
    );
    for (const key of activeEdgeKeys) {
      const [firstId, secondId] = key.split("|") as [string, string];
      const pairPoolBefore =
        (healthyBeforeByArmyId.get(firstId) ?? 0) +
        (healthyBeforeByArmyId.get(secondId) ?? 0);
      const progressThreshold = Math.max(
        1,
        BATTLE_CONFIG.STALL_CASUALTY_FRACTION_PER_SECOND * pairPoolBefore,
      );
      if ((bodiesLostByEdge.get(key) ?? 0) < progressThreshold) {
        stalledTurnsByEdge.set(key, (stalledTurnsByEdge.get(key) ?? 0) + 1);
      }
      if (
        !resolvedTurnByEdge.has(key) &&
        (sumHealthy(armyById.get(firstId)!) === 0 ||
          sumHealthy(armyById.get(secondId)!) === 0)
      ) {
        resolvedTurnByEdge.set(key, turn);
      }
    }
  }
  throw new Error(`battle did not resolve within ${maxTurns} turns`);
}

function simulateDuel(
  first: BattleArmy,
  second: BattleArmy,
  maxTurns: number,
): { turns: number; stalledTurns: number } {
  const { resolvedTurnByEdge, stalledTurnsByEdge } = simulateBattle(
    [first, second],
    [[first.id, second.id]],
    maxTurns,
  );
  const key = edgeKey(first.id, second.id);
  const turns = resolvedTurnByEdge.get(key);
  if (turns === undefined) {
    throw new Error(`duel did not resolve within ${maxTurns} turns`);
  }
  return { turns, stalledTurns: stalledTurnsByEdge.get(key) ?? 0 };
}

const SHIELD = { attack: 9, defense: 13, health: 85 };

describe("stall fatigue / battle pacing", () => {
  it("never touches a fight that is progressing, even a slow one", () => {
    const first = makeArmy({ kingdomId: "X", healthyCount: 1000, ...SHIELD });
    const second = makeArmy({ kingdomId: "Y", healthyCount: 1000, ...SHIELD });

    const { turns, stalledTurns } = simulateDuel(first, second, 1000);
    expect(turns).toBeGreaterThan(300);
    expect(turns).toBeLessThan(BATTLE_CONFIG.MAX_BATTLE_SECONDS);
    expect(stalledTurns).toBeLessThan(100);
  });

  it("resolves a defense-buffed turtle mirror before the MAX_TURNS valve", () => {
    const first = makeArmy({
      kingdomId: "X",
      healthyCount: 1000,
      ...SHIELD,
      defense: 16,
    });
    const second = makeArmy({
      kingdomId: "Y",
      healthyCount: 1000,
      ...SHIELD,
      defense: 16,
    });

    const { turns } = simulateDuel(first, second, 1000);
    expect(turns).toBeLessThan(BATTLE_CONFIG.MAX_BATTLE_SECONDS);
  });

  it("escalates a true stall until it resolves", () => {
    const first = makeArmy({ kingdomId: "X", healthyCount: 5, ...SHIELD });
    const second = makeArmy({ kingdomId: "Y", healthyCount: 5, ...SHIELD });

    const { turns, stalledTurns } = simulateDuel(first, second, 200);
    expect(turns).toBeLessThan(80);
    expect(stalledTurns).toBeGreaterThan(0);
  });

  it("a stalled pair never fatigues a healthy fight in the same battle", () => {
    const soloFirst = makeArmy({
      kingdomId: "X",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const soloSecond = makeArmy({
      kingdomId: "Y",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const baseline = simulateDuel(soloFirst, soloSecond, 200);

    const archersA = makeArmy({
      kingdomId: "X",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const archersB = makeArmy({
      kingdomId: "Y",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const turtleA = makeArmy({ kingdomId: "W", healthyCount: 5, ...SHIELD });
    const turtleB = makeArmy({ kingdomId: "Z", healthyCount: 5, ...SHIELD });

    const { resolvedTurnByEdge, stalledTurnsByEdge } = simulateBattle(
      [archersA, archersB, turtleA, turtleB],
      [
        [archersA.id, archersB.id],
        [turtleA.id, turtleB.id],
      ],
      200,
    );

    const archerEdge = edgeKey(archersA.id, archersB.id);
    const turtleEdge = edgeKey(turtleA.id, turtleB.id);

    expect(stalledTurnsByEdge.get(turtleEdge) ?? 0).toBeGreaterThan(0);
    expect(stalledTurnsByEdge.get(archerEdge) ?? 0).toBe(baseline.stalledTurns);
    expect(resolvedTurnByEdge.get(archerEdge)).toBe(baseline.turns);
    expect(resolvedTurnByEdge.get(turtleEdge)).toBeLessThan(80);
  });

  it("leaves fast fights and mismatches completely alone", () => {
    const firstArchers = makeArmy({
      kingdomId: "X",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const secondArchers = makeArmy({
      kingdomId: "Y",
      healthyCount: 1000,
      attack: 16,
      defense: 3,
      health: 50,
    });
    const archerResult = simulateDuel(firstArchers, secondArchers, 120);
    expect(archerResult.turns).toBeLessThan(60);

    const doomstack = makeArmy({ kingdomId: "X", healthyCount: 10_000 });
    const camp = makeArmy({ npcId: "npc_camp", healthyCount: 30 });
    expect(simulateDuel(doomstack, camp, 5).turns).toBe(1);
    expect(sumHealthy(doomstack)).toBe(10_000);
    expect(sumHealthy(camp)).toBe(0);
  });
});

describe("applyCasualties", () => {
  it("converts HP damage to bodies and splits ~20% dead / ~80% wounded", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 100 });

    const result = applyCasualties(army, 5_000);

    expect(result.totalNewDead).toBe(10);
    expect(result.totalNewWounded).toBe(40);
    expect(result.totalHealthyRemaining).toBe(50);
    expect(army.troopGroups[0]!.healthyCount).toBe(50);
    expect(army.troopGroups[0]!.woundedCount).toBe(40);
  });

  it("keeps a running total of troops wounded across hits", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 100 });

    applyCasualties(army, 5_000);
    applyCasualties(army, 2_500);

    expect(army.troopsWounded).toBe(
      army.troopGroups[0]!.woundedCount -
        army.troopGroups[0]!.startingWoundedCount,
    );
    expect(army.troopsWounded).toBeGreaterThan(40);
  });

  it("higher-health troops absorb the same damage with fewer casualties", () => {
    const tough = makeArmy({ kingdomId: "X", healthyCount: 100 });
    tough.troopGroups[0]!.health = 500;
    const frail = makeArmy({ kingdomId: "Y", healthyCount: 100 });

    applyCasualties(tough, 5_000);
    applyCasualties(frail, 5_000);

    expect(tough.troopGroups[0]!.healthyCount).toBe(90);
    expect(frail.troopGroups[0]!.healthyCount).toBe(50);
  });

  it("health buffs make every troop absorb more before falling", () => {
    const now = Date.now();
    const buffed = makeArmy({ kingdomId: "X", healthyCount: 100 });
    const troopType = buffed.troopGroups[0]!.type;
    addModifier(buffed, "health", 100, 60, "fortitude", now);
    const typeBuffed = makeArmy({ kingdomId: "Y", healthyCount: 100 });
    addModifier(
      typeBuffed,
      `${troopType}Health` as TroopTypeStat,
      100,
      60,
      "drilled",
      now,
    );
    const plain = makeArmy({ kingdomId: "Z", healthyCount: 100 });

    applyCasualties(buffed, 5_000, now);
    applyCasualties(typeBuffed, 5_000, now);
    applyCasualties(plain, 5_000, now);

    expect(buffed.troopGroups[0]!.healthyCount).toBe(75);
    expect(typeBuffed.troopGroups[0]!.healthyCount).toBe(75);
    expect(plain.troopGroups[0]!.healthyCount).toBe(50);
  });

  it("healing restores fewer bodies when health buffs make each one dearer", () => {
    const now = Date.now();
    const buffed = makeArmy({ kingdomId: "X", healthyCount: 100 });
    applyCasualties(buffed, 5_000, now);
    addModifier(buffed, "health", 100, 60, "fortitude", now);

    expect(applyHealing(buffed, 2_000, now).totalRestored).toBe(10);
  });

  it("carries sub-lethal chip damage into later turns", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 10 });

    const first = applyCasualties(army, 60);
    expect(first.totalDamageTaken).toBe(0);
    expect(army.troopGroups[0]!.healthyCount).toBe(10);
    expect(army.troopGroups[0]!.damageCarry).toBe(60);

    const second = applyCasualties(army, 60);
    expect(second.totalDamageTaken).toBe(1);
    expect(army.troopGroups[0]!.healthyCount).toBe(9);
    expect(army.troopGroups[0]!.damageCarry).toBe(20);
  });

  it("caps casualties at the healthy pool", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 100 });

    const result = applyCasualties(army, 100_000);

    expect(result.totalDamageTaken).toBe(100);
    expect(result.totalHealthyRemaining).toBe(0);
    expect(result.totalNewDead + result.totalNewWounded).toBe(100);
  });

  it("no-ops on zero damage", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 100 });

    const result = applyCasualties(army, 0);

    expect(result.totalDamageTaken).toBe(0);
    expect(army.troopGroups[0]!.healthyCount).toBe(100);
  });

  it("distributes damage across troop groups proportionally to their size", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 75 });
    army.troopGroups.push({
      troopId: "troop_second",
      name: "Test Cavalry",
      type: "cavalry",
      faction: "orc",
      tier: 1,
      attack: 10,
      defense: 10,
      health: 100,
      power: 1,
      attackRange: 1,
      healthyCount: 25,
      woundedCount: 0,
      damageCarry: 0,
      healCarry: 0,
      startingHealthyCount: 25,
      startingWoundedCount: 0,
    });

    const result = applyCasualties(army, 2_000);

    expect(result.totalDamageTaken).toBe(20);
    expect(army.troopGroups[0]!.healthyCount).toBe(60);
    expect(army.troopGroups[1]!.healthyCount).toBe(20);
  });

  it("empties every group when damage exceeds the whole army", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 30 });
    army.troopGroups.push({
      troopId: "troop_second",
      name: "Test Cavalry",
      type: "cavalry",
      faction: "orc",
      tier: 1,
      attack: 10,
      defense: 10,
      health: 100,
      power: 1,
      attackRange: 1,
      healthyCount: 70,
      woundedCount: 0,
      damageCarry: 0,
      healCarry: 0,
      startingHealthyCount: 70,
      startingWoundedCount: 0,
    });

    const result = applyCasualties(army, 100_000);

    expect(result.totalHealthyRemaining).toBe(0);
    expect(army.troopGroups[0]!.healthyCount).toBe(0);
    expect(army.troopGroups[1]!.healthyCount).toBe(0);
    const totalWounded =
      army.troopGroups[0]!.woundedCount + army.troopGroups[1]!.woundedCount;
    expect(result.totalNewDead + totalWounded).toBe(100);
  });
});

function pushGroup(army: BattleArmy, type: string, healthyCount: number): void {
  army.troopGroups.push({
    troopId: `troop_${army.id}_${type}`,
    name: `Test ${type}`,
    type,
    faction: "orc",
    tier: 1,
    attack: 10,
    defense: 10,
    health: 100,
    power: 1,
    attackRange: 1,
    healthyCount,
    woundedCount: 0,
    damageCarry: 0,
    healCarry: 0,
    startingHealthyCount: healthyCount,
    startingWoundedCount: 0,
  });
}

describe("counters and backline", () => {
  it("applies the rock-paper-scissors multiplier to effective attack", () => {
    const spears = makeArmy({
      id: "spear",
      kingdomId: "X",
      healthyCount: 100,
      type: "spearmen",
    });
    const cavalry = makeArmy({
      id: "cav",
      kingdomId: "Y",
      healthyCount: 100,
      type: "cavalry",
    });
    const graph = makeGraph([["spear", "cav"]]);

    const pairs = computeTurnDamage([spears, cavalry], graph, Date.now());

    expect(pairDamage(pairs, "spear", "cav")).toBe(270);
    expect(pairDamage(pairs, "cav", "spear")).toBe(125);
  });

  it("screens backline groups from damage while a melee screen stands", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 50 });
    pushGroup(army, "archer", 50);

    const result = applyCasualties(army, 2_000);

    expect(result.totalDamageTaken).toBe(20);
    expect(army.troopGroups[0]!.healthyCount).toBe(30);
    expect(army.troopGroups[1]!.healthyCount).toBe(50);
    expect(army.troopGroups[1]!.woundedCount).toBe(0);
  });

  it("exposes the backline the turn after the screen falls", () => {
    const army = makeArmy({ kingdomId: "X", healthyCount: 10 });
    pushGroup(army, "archer", 100);

    const firstTurn = applyCasualties(army, 5_000);
    expect(firstTurn.totalDamageTaken).toBe(10);
    expect(army.troopGroups[0]!.healthyCount).toBe(0);
    expect(army.troopGroups[1]!.healthyCount).toBe(100);

    const secondTurn = applyCasualties(army, 2_000);
    expect(secondTurn.totalDamageTaken).toBe(20);
    expect(army.troopGroups[1]!.healthyCount).toBe(80);
  });

  it("backline contributes attack but no defense to the exchange", () => {
    const attacker = makeArmy({
      id: "atk",
      kingdomId: "X",
      healthyCount: 100,
    });
    const screened = makeArmy({
      id: "scr",
      kingdomId: "Y",
      healthyCount: 50,
    });
    pushGroup(screened, "archer", 50);
    const graph = makeGraph([["atk", "scr"]]);

    const pairs = computeTurnDamage([attacker, screened], graph, Date.now());

    expect(pairDamage(pairs, "atk", "scr")).toBe(222);
    expect(pairDamage(pairs, "scr", "atk")).toBe(178);
  });

  it("a pure-archer army is its own frontline and takes damage normally", () => {
    const archers = makeArmy({
      kingdomId: "X",
      healthyCount: 100,
      type: "archer",
    });

    const result = applyCasualties(archers, 2_000);

    expect(result.totalDamageTaken).toBe(20);
    expect(archers.troopGroups[0]!.healthyCount).toBe(80);
  });
});

describe("combat rolls (hit / crit / evasion / block)", () => {
  function rollDamage(
    configure: (attacker: BattleArmy, defender: BattleArmy) => void,
    random: RandomSource = Math.random,
  ): number {
    const attacker = makeArmy({
      id: "atk",
      kingdomId: "X",
      healthyCount: 100,
      attack: 10,
    });
    const defender = makeArmy({
      id: "def",
      kingdomId: "Y",
      healthyCount: 100,
      defense: 0,
    });
    configure(attacker, defender);
    const graph = makeGraph([["atk", "def"]]);
    const pairs = computeTurnDamage(
      [attacker, defender],
      graph,
      Date.now(),
      () => 1,
      () => 1,
      random,
    );
    return pairDamage(pairs, "atk", "def")!;
  }

  it("deals the full budget when every roll stat is neutral", () => {
    expect(rollDamage(() => {})).toBe(500);
  });

  it("doubles the whole swing when the army's crit roll lands", () => {
    const damage = rollDamage(
      (attacker) => {
        attacker.rolls.critChance = 0.5;
        attacker.rolls.critDamage = 2;
      },
      () => 0,
    );
    expect(damage).toBe(1000);
  });

  it("leaves the swing alone when the army's crit roll misses", () => {
    const damage = rollDamage(
      (attacker) => {
        attacker.rolls.critChance = 0.5;
        attacker.rolls.critDamage = 2;
      },
      () => 1,
    );
    expect(damage).toBe(500);
  });

  it("hitChance below 1 scales damage down by the miss rate", () => {
    const damage = rollDamage((attacker) => {
      attacker.rolls.hitChance = 0.4;
    });
    expect(damage).toBe(200);
  });

  it("a guaranteed crit scales by exactly critDamage, ignoring the miss rate", () => {
    const damage = rollDamage((attacker) => {
      attacker.rolls.hitChance = 0.4;
      attacker.rolls.critChance = 0;
      attacker.rolls.critDamage = 3;
      attacker.rolls = guaranteedCritRolls(attacker.rolls);
    });
    expect(damage).toBe(1500);
  });

  it("guaranteedCritRolls leaves the army's own rolls untouched", () => {
    const rolls: CombatRollStats = {
      hitChance: 0.4,
      evasionChance: 0.1,
      blockChance: 0.2,
      critChance: 0,
      critDamage: 3,
    };
    const boosted = guaranteedCritRolls(rolls);

    expect(rolls.hitChance).toBe(0.4);
    expect(rolls.critChance).toBe(0);
    expect(boosted).toEqual({ ...rolls, hitChance: 1, critChance: 1 });
  });

  it("evasion negates that fraction of incoming damage", () => {
    const damage = rollDamage((_attacker, defender) => {
      defender.rolls.evasionChance = 0.25;
    });
    expect(damage).toBe(375);
  });

  it("block halves the hits it lands on (blockChance × BLOCK_DAMAGE_REDUCTION)", () => {
    const damage = rollDamage((_attacker, defender) => {
      defender.rolls.blockChance = 1;
    });
    expect(damage).toBe(
      Math.floor(500 * (1 - BATTLE_CONFIG.BLOCK_DAMAGE_REDUCTION)),
    );
  });

  it("stacks attacker offense with defender mitigation multiplicatively", () => {
    const damage = rollDamage(
      (attacker, defender) => {
        attacker.rolls.hitChance = 0.8;
        attacker.rolls.critChance = 0.5;
        attacker.rolls.critDamage = 3;
        defender.rolls.evasionChance = 0.5;
        defender.rolls.blockChance = 0.5;
      },
      () => 0,
    );
    expect(damage).toBe(450);
  });
});

function makeBattle(armies: BattleArmy[], edges: Array<[string, string]>) {
  const state = new BattleState();
  state.armies = armies;
  state.engagements = makeGraph(edges);
  return state;
}

function damageBetween(
  state: BattleState,
  fromArmyId: string,
  toArmyId: string,
  now: number,
): number {
  const pairs = computeTurnDamage(
    state.armies,
    state.engagements,
    now,
    () => 1,
    () => 1,
  );
  return (
    pairs.find(
      (pair) => pair.fromArmyId === fromArmyId && pair.toArmyId === toArmyId,
    )?.damage ?? 0
  );
}

describe("Crown of Thorns in the damage pipeline", () => {
  const now = 10_000;

  it("only cuts incoming damage once the army drops below half strength", () => {
    const attacker = makeArmy({ healthyCount: 1000, kingdomId: "k1" });
    const defender = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    defender.skills = [equippedFixture("Crown of Thorns")];
    const state = makeBattle(
      [attacker, defender],
      [[attacker.id, defender.id]],
    );

    const healthy = damageBetween(state, attacker.id, defender.id, now);

    defender.troopGroups[0]!.startingHealthyCount = 3000;
    const wounded = damageBetween(state, attacker.id, defender.id, now);

    expect(wounded).toBeLessThan(healthy);
    expect(wounded / healthy).toBeCloseTo(0.9, 2);
  });

  it("announces once when it switches on, and again only after recovering", () => {
    const army = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    army.skills = [equippedFixture("Crown of Thorns")];
    const state = makeBattle([army], []);
    army.activeGatedSkillIds = new Set();

    announceGatedPassives(state, now);
    expect(army.newProcs ?? []).toHaveLength(0);

    army.troopGroups[0]!.startingHealthyCount = 3000;
    announceGatedPassives(state, now);
    expect(army.newProcs).toEqual([
      { skillId: army.skills[0]!.skillId, skillName: "Crown of Thorns" },
    ]);
    const lines = renderChronicle(state.chronicle, {
      armyId: army.id,
      nameOf: () => "Baldwin",
      isEnemy: () => false,
    }).map((line) => line.replace(/<[^>]+>/g, ""));
    expect(lines.at(-1)).toBe(
      "  Baldwin's [Crown of Thorns] activates: Damage Taken -10%, Healing Received +10%",
    );

    announceGatedPassives(state, now + 5_000);
    expect(army.newProcs).toHaveLength(1);

    army.troopGroups[0]!.startingHealthyCount = 1000;
    announceGatedPassives(state, now + 6_000);
    army.troopGroups[0]!.startingHealthyCount = 3000;
    announceGatedPassives(state, now + 10_000);
    expect(army.newProcs).toHaveLength(2);
  });

  it("leaves an army without the skill untouched at the same health", () => {
    const attacker = makeArmy({ healthyCount: 1000, kingdomId: "k1" });
    const defender = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    defender.troopGroups[0]!.startingHealthyCount = 3000;
    const state = makeBattle(
      [attacker, defender],
      [[attacker.id, defender.id]],
    );

    const bare = damageBetween(state, attacker.id, defender.id, now);
    defender.skills = [equippedFixture("Crown of Thorns")];
    const warded = damageBetween(state, attacker.id, defender.id, now);

    expect(warded).toBeLessThan(bare);
  });
});

describe("defense buffs in the damage pipeline", () => {
  const now = 10_000;

  it("blunts incoming damage while the modifier is live, not after", () => {
    const attacker = makeArmy({ healthyCount: 1000, kingdomId: "k1" });
    const defender = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    const state = makeBattle(
      [attacker, defender],
      [[attacker.id, defender.id]],
    );

    const bare = damageBetween(state, attacker.id, defender.id, now);

    addModifier(defender, "defense", 33, 3, "defiance", now);
    expect(damageBetween(state, attacker.id, defender.id, now)).toBeLessThan(
      bare,
    );

    expect(damageBetween(state, attacker.id, defender.id, now + 4_000)).toBe(
      bare,
    );
  });
});

describe("effectiveRolls", () => {
  const now = 10_000;

  it("reads a buff percent as points on a 0..1 chance", () => {
    const army = makeArmy({ healthyCount: 100 });
    army.rolls = { ...NEUTRAL_ROLLS, evasionChance: 0.1 };
    addModifier(army, "evasionChance", 15, 3, "riposte", now);

    expect(effectiveRolls(army, now).evasionChance).toBeCloseTo(0.25);
  });

  it("clamps a chance stack at certainty", () => {
    const army = makeArmy({ healthyCount: 100 });
    army.rolls = { ...NEUTRAL_ROLLS, blockChance: 0.9 };
    addModifier(army, "blockChance", 50, 3, "skill_a", now);

    expect(effectiveRolls(army, now).blockChance).toBe(1);
  });

  it("leaves the army's stored rolls alone", () => {
    const army = makeArmy({ healthyCount: 100 });
    addModifier(army, "critChance", 25, 3, "skill_a", now);

    effectiveRolls(army, now);
    expect(army.rolls.critChance).toBe(NEUTRAL_ROLLS.critChance);
  });
});

describe("applyHealing", () => {
  it("pulls wounded troops back into the healthy pool", () => {
    const army = makeArmy({ healthyCount: 100, health: 100 });
    army.troopGroups[0]!.woundedCount = 20;

    expect(applyHealing(army, 509).totalRestored).toBe(5);
    expect(army.troopGroups[0]!.healthyCount).toBe(105);
    expect(army.troopGroups[0]!.woundedCount).toBe(15);
  });

  it("banks the leftover HP toward the next body", () => {
    const army = makeArmy({ healthyCount: 100, health: 100 });
    army.troopGroups[0]!.woundedCount = 20;

    applyHealing(army, 50);
    expect(army.troopGroups[0]!.healthyCount).toBe(100);
    applyHealing(army, 50);
    expect(army.troopGroups[0]!.healthyCount).toBe(101);
  });

  it("never restores more bodies than the group has wounded", () => {
    const army = makeArmy({ healthyCount: 100, health: 100 });
    army.troopGroups[0]!.woundedCount = 2;

    expect(applyHealing(army, 100_000).totalRestored).toBe(2);
    expect(army.troopGroups[0]!.woundedCount).toBe(0);
  });

  it("does nothing for an army that has taken no casualties", () => {
    const army = makeArmy({ healthyCount: 100, health: 100 });
    expect(applyHealing(army, 5_000).totalRestored).toBe(0);
    expect(army.troopGroups[0]!.healthyCount).toBe(100);
  });
});

describe("The Leper King's Defiance", () => {
  const now = 10_000;

  function makeDefianceBattle() {
    const caster = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k1",
    });
    const target = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    caster.skills = [equippedFixture("The Leper King's Defiance")];
    caster.troopGroups[0]!.woundedCount = 50;
    caster.rage = 1000;
    caster.pendingCastSkillId = caster.skills[0]!.skillId;
    return {
      caster,
      target,
      state: makeBattle([caster, target], [[caster.id, target.id]]),
    };
  }

  it("holds the cast until rage is full", () => {
    const { caster, state } = makeDefianceBattle();
    caster.rage = 999;

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(999);
  });

  it("never casts on its own, even at full rage", () => {
    const { caster, state } = makeDefianceBattle();
    caster.pendingCastSkillId = null;

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(1000);
  });

  it("spends only the skill's requirement", () => {
    const { caster, state } = makeDefianceBattle();
    caster.skills[0]!.rageRequirement = 600;

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toHaveLength(1);
    expect(caster.rage).toBe(400);
    expect(caster.pendingCastSkillId).toBeNull();
  });

  it("drops a queued cast it can no longer pay for", () => {
    const { caster, state } = makeDefianceBattle();
    caster.rage = 500;

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(500);
    expect(caster.pendingCastSkillId).toBeNull();
  });

  it("cancels a queued cast when silenced, without spending rage", () => {
    const { caster, state } = makeDefianceBattle();
    caster.statuses = [{ status: "silence", expiresAt: now + 1_000 }];

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(1000);
    expect(caster.pendingCastSkillId).toBeNull();
  });

  it("lets an army with no player (an NPC) cast by itself", () => {
    const caster = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    caster.skills = [equippedFixture("The Leper King's Defiance")];
    caster.rage = 1000;
    const state = makeBattle([caster, target], [[caster.id, target.id]]);

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toHaveLength(1);
    expect(caster.rage).toBe(0);
  });

  it("spends the rage and reports the cast", () => {
    const { caster, target, state } = makeDefianceBattle();

    const events = castReadySkills(state, newTurnDamageLedger(), now);

    expect(events).toHaveLength(1);
    expect(events[0]!.combatantId).toBe(caster.id);
    expect(events[0]!.targetCombatantId).toBe(target.id);
    expect(events[0]!.skillName).toBe("The Leper King's Defiance");
    expect(caster.rage).toBe(0);
  });

  it("lands its damage on the target and credits the caster", () => {
    const { caster, target, state } = makeDefianceBattle();
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now);

    expect(target.troopGroups[0]!.healthyCount).toBe(994);
    expect(ledger.casualties.get(target.id)!.totalDamageTaken).toBe(6);
    expect(ledger.damageCredit.get(caster.id)).toBe(6);
    expect(ledger.hits.get(target.id)).toHaveLength(1);
    expect(caster.killsDealt + caster.woundedDealt).toBe(6);
  });

  it("buffs its own army's defense rather than the target's", () => {
    const { caster, target, state } = makeDefianceBattle();

    castReadySkills(state, newTurnDamageLedger(), now);

    expect(caster.modifiers).toHaveLength(1);
    expect(caster.modifiers[0]!.stat).toBe("defense");
    expect(caster.modifiers[0]!.percent).toBe(20);
    expect(caster.modifiers[0]!.expiresAt).toBe(now + 3_000);
    expect(target.modifiers).toEqual([]);
  });

  it("heals its own army", () => {
    const { caster, state } = makeDefianceBattle();

    castReadySkills(state, newTurnDamageLedger(), now);

    expect(caster.troopGroups[0]!.healthyCount).toBe(1005);
    expect(caster.troopGroups[0]!.woundedCount).toBe(45);
  });

  it("flags both sides for a roster broadcast", () => {
    const { caster, target, state } = makeDefianceBattle();
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now);

    expect([...ledger.troopsChanged].sort()).toEqual(
      [caster.id, target.id].sort(),
    );
  });

  it("heals harder while Crown of Thorns is up", () => {
    const { caster, state } = makeDefianceBattle();
    caster.skills.push(equippedFixture("Crown of Thorns", { level: 5 }));
    caster.troopGroups[0]!.startingHealthyCount = 3000;

    castReadySkills(state, newTurnDamageLedger(), now);

    expect(caster.troopGroups[0]!.healthyCount).toBe(1006);
  });

  it("holds the cast while silenced", () => {
    const { caster, state } = makeDefianceBattle();
    caster.statuses = [{ status: "silence", expiresAt: now + 1_000 }];

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(1000);
  });

  it("holds the cast with no hostile army in reach", () => {
    const { caster, state } = makeDefianceBattle();
    state.engagements = makeGraph([]);

    expect(castReadySkills(state, newTurnDamageLedger(), now)).toEqual([]);
    expect(caster.rage).toBe(1000);
  });
});
describe("damage instances carry their own flavor", () => {
  const now = 10_000;

  function makeCaster(kingdomId: string): BattleArmy {
    const caster = makeArmy({ healthyCount: 1000, health: 100, kingdomId });
    caster.skills = [equippedFixture("The Leper King's Defiance")];
    caster.rage = 1000;
    caster.pendingCastSkillId = caster.skills[0]!.skillId;
    return caster;
  }

  it("tags a skill hit with the skill's damage type, not the grind's", () => {
    const caster = makeCaster("k1");
    const target = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    const state = makeBattle([caster, target], [[caster.id, target.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now);

    expect(ledger.hits.get(target.id)).toEqual([
      { amount: 6, hp: 608, type: "physical", isCrit: false, skill: true },
    ]);
  });

  it("reports a fully shielded hit as absorbed, with its HP but no bodies", () => {
    const caster = makeCaster("k1");
    const target = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    target.shield = { amount: 5000, expiresAt: Infinity };
    const state = makeBattle([caster, target], [[caster.id, target.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now);

    expect(ledger.hits.get(target.id)).toEqual([
      {
        amount: 0,
        hp: 608,
        type: "physical",
        isCrit: false,
        skill: true,
        outcome: "absorb",
      },
    ]);
    expect(target.shield?.amount).toBe(5000 - 608);
    expect(ledger.damageCredit.get(caster.id) ?? 0).toBe(0);
  });

  it("keeps two casts on the same target as separate hits", () => {
    const firstCaster = makeCaster("k1");
    const secondCaster = makeCaster("k3");
    const target = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    const state = makeBattle(
      [firstCaster, secondCaster, target],
      [
        [firstCaster.id, target.id],
        [secondCaster.id, target.id],
      ],
    );
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now);

    expect(ledger.hits.get(target.id)).toHaveLength(2);
    expect(ledger.casualties.get(target.id)!.totalDamageTaken).toBe(12);
  });
});
describe("crit rolls", () => {
  const alwaysCrit: RandomSource = () => 0;
  const neverCrit: RandomSource = () => 1;

  describe("resolveSwingCrit", () => {
    const doubleDamage: CombatRollStats = {
      ...NEUTRAL_ROLLS,
      critChance: 0.5,
      critDamage: 2,
    };

    it("crits the whole swing when the army's one roll lands", () => {
      const swing = resolveSwingCrit(doubleDamage, alwaysCrit);
      expect(swing.multiplier).toBe(2);
      expect(swing.isCrit).toBe(true);
    });

    it("leaves damage untouched when the roll misses", () => {
      const swing = resolveSwingCrit(doubleDamage, neverCrit);
      expect(swing.multiplier).toBe(1);
      expect(swing.isCrit).toBe(false);
    });

    it("skips the roll entirely when crit is impossible or certain", () => {
      let draws = 0;
      const counting: RandomSource = () => {
        draws += 1;
        return 0.5;
      };
      expect(
        resolveSwingCrit({ ...doubleDamage, critChance: 0 }, counting).isCrit,
      ).toBe(false);
      expect(
        resolveSwingCrit({ ...doubleDamage, critChance: 1 }, counting).isCrit,
      ).toBe(true);
      expect(draws).toBe(0);
    });

    it("averages out to the same damage as the old per-troop blend", () => {
      let crits = 0;
      const trials = 20_000;
      for (let trial = 0; trial < trials; trial++) {
        if (resolveSwingCrit(doubleDamage, Math.random).isCrit) crits += 1;
      }
      expect(crits / trials).toBeGreaterThan(0.47);
      expect(crits / trials).toBeLessThan(0.53);
    });
  });

  describe("swings within a turn", () => {
    function swingsFor(
      attacks: number,
      critRollsBySwing: number[],
    ): { damage: number; isCrit: boolean }[] {
      const attacker = makeArmy({
        id: "atk",
        kingdomId: "X",
        healthyCount: 100,
        attack: 10,
      });
      attacker.rolls.critChance = 0.5;
      attacker.rolls.critDamage = 2;
      const defender = makeArmy({
        id: "def",
        kingdomId: "Y",
        healthyCount: 100,
        defense: 0,
      });

      const pairs = computeTurnDamage(
        [attacker, defender],
        makeGraph([["atk", "def"]]),
        Date.now(),
        () => 1,
        (armyId) => (armyId === "atk" ? attacks : 0),
        sequenceRandom(critRollsBySwing),
      );
      return pairs.find((pair) => pair.fromArmyId === "atk")!.swings;
    }

    it("rolls each swing separately, so one can crit and the next not", () => {
      const swings = swingsFor(2, [0.1, 0.9]);

      expect(swings.map((swing) => swing.isCrit)).toEqual([true, false]);
      expect(swings[0]!.damage).toBeGreaterThan(swings[1]!.damage);
    });

    it("reports a total that is the sum of its swings", () => {
      const attacker = makeArmy({
        id: "atk",
        kingdomId: "X",
        healthyCount: 100,
        attack: 10,
      });
      const defender = makeArmy({
        id: "def",
        kingdomId: "Y",
        healthyCount: 100,
        defense: 0,
      });

      const pairs = computeTurnDamage(
        [attacker, defender],
        makeGraph([["atk", "def"]]),
        Date.now(),
        () => 1,
        (armyId) => (armyId === "atk" ? 3 : 0),
      );
      const pair = pairs.find((entry) => entry.fromArmyId === "atk")!;

      expect(pair.swings).toHaveLength(3);
      expect(pair.swings.reduce((sum, swing) => sum + swing.damage, 0)).toBe(
        pair.damage,
      );
    });
  });

  describe("a skill's crit", () => {
    function castDefiance(random: RandomSource, critDamage = 2) {
      const caster = makeArmy({
        healthyCount: 1000,
        health: 100,
        kingdomId: "k1",
      });
      const target = makeArmy({
        healthyCount: 1000,
        health: 100,
        kingdomId: "k2",
      });
      caster.skills = [equippedFixture("The Leper King's Defiance")];
      caster.rage = 1000;
      caster.pendingCastSkillId = caster.skills[0]!.skillId;
      caster.rolls.critChance = 0.5;
      caster.rolls.critDamage = critDamage;

      const state = makeBattle([caster, target], [[caster.id, target.id]]);
      const ledger = newTurnDamageLedger();
      castReadySkills(state, ledger, 10_000, random);
      return ledger.hits.get(target.id)!;
    }

    it("takes one roll for the whole cast, not one per troop", () => {
      expect(castDefiance(alwaysCrit)).toEqual([
        { amount: 12, hp: 1216, type: "physical", isCrit: true, skill: true },
      ]);
    });

    it("lands as an ordinary hit when the roll misses", () => {
      expect(castDefiance(neverCrit)).toEqual([
        { amount: 6, hp: 608, type: "physical", isCrit: false, skill: true },
      ]);
    });
  });
});
describe("practice targets", () => {
  const now = 10_000;

  function makeDummy(overrides: { healthyCount?: number } = {}): BattleArmy {
    return makeArmy({
      id: "dummy",
      npcId: "dummy",
      healthyCount: overrides.healthyCount ?? 1000,
      health: 100,
      invulnerable: true,
      harmless: true,
    });
  }

  it("deals no damage at all", () => {
    const dummy = makeDummy();
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const pairs = computeTurnDamage(
      [dummy, player],
      makeGraph([["dummy", "atk"]]),
      now,
    );

    expect(pairs.some((pair) => pair.fromArmyId === "dummy")).toBe(false);
    expect(pairs.some((pair) => pair.fromArmyId === "atk")).toBe(true);
  });

  it("still takes real damage, so the attacker sees real numbers", () => {
    const dummy = makeDummy();
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const pairs = computeTurnDamage(
      [dummy, player],
      makeGraph([["dummy", "atk"]]),
      now,
    );

    const incoming = pairs.find((pair) => pair.toArmyId === "dummy")!;
    expect(incoming.damage).toBeGreaterThan(0);
    expect(
      applyCasualties(dummy, incoming.damage).totalDamageTaken,
    ).toBeGreaterThan(0);
  });

  it("puts every body back when restored", () => {
    const dummy = makeDummy();
    applyCasualties(dummy, 50_000);
    expect(dummy.troopGroups[0]!.healthyCount).toBeLessThan(1000);

    restoreInvulnerableArmy(dummy);

    expect(dummy.troopGroups[0]!.healthyCount).toBe(1000);
    expect(dummy.troopGroups[0]!.woundedCount).toBe(0);
    expect(dummy.troopGroups[0]!.damageCarry).toBe(0);
  });

  it("cannot be worn down, so its defense stays constant between swings", () => {
    const dummy = makeDummy();
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const graph = makeGraph([["dummy", "atk"]]);

    const first = computeTurnDamage([dummy, player], graph, now).find(
      (pair) => pair.toArmyId === "dummy",
    )!.damage;

    applyCasualties(dummy, first);
    restoreInvulnerableArmy(dummy);

    const second = computeTurnDamage([dummy, player], graph, now).find(
      (pair) => pair.toArmyId === "dummy",
    )!.damage;

    expect(second).toBe(first);
  });

  it("awards no commander XP, because nothing was destroyed", () => {
    const dummy = makeDummy();
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const state = makeBattle([dummy, player], [["dummy", "atk"]]);

    applyCasualties(dummy, 50_000);
    restoreInvulnerableArmy(dummy);

    expect(powerDestroyedBy(state, player)).toBe(0);
  });

  it("marks the fight as practice so no report is mailed", () => {
    const dummy = makeDummy();
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });

    expect(isPracticeBattle(makeBattle([dummy, player], []))).toBe(true);
    expect(isPracticeBattle(makeBattle([player], []))).toBe(false);
  });

  it("takes skill damage without crediting the caster a kill", () => {
    const caster = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k1",
    });
    caster.skills = [equippedFixture("The Leper King's Defiance")];
    caster.rage = 1000;
    caster.pendingCastSkillId = caster.skills[0]!.skillId;
    const dummy = makeDummy();
    const state = makeBattle([caster, dummy], [[caster.id, dummy.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 1);

    expect(ledger.hits.get(dummy.id)).toEqual([
      { amount: 6, hp: 608, type: "physical", isCrit: false, skill: true },
    ]);
    expect(caster.killsDealt).toBe(0);
    expect(caster.woundedDealt).toBe(0);
    expect(state.pendingKingdomStats.size).toBe(0);
  });
});

describe("attack speed modifiers", () => {
  it("a timed attackSpeed debuff slows the cadence", () => {
    const normal = makeArmy({ healthyCount: 100 });
    const slowed = makeArmy({ healthyCount: 100 });
    addModifier(slowed, "attackSpeed", -50, 60, "dragnet", Date.now());

    const baseline = attacksOverSeconds(normal, 10);
    expect(attacksOverSeconds(slowed, 10)).toBeCloseTo(baseline / 2, 0);
  });

  it("a timed attackSpeed buff quickens it", () => {
    const normal = makeArmy({ healthyCount: 100 });
    const hasted = makeArmy({ healthyCount: 100 });
    addModifier(hasted, "attackSpeed", 50, 60, "haste", Date.now());

    expect(attacksOverSeconds(hasted, 10)).toBeGreaterThan(
      attacksOverSeconds(normal, 10),
    );
  });
});

describe("cast effect conditions", () => {
  const now = 10_000;

  function castWith(effect: SkillEffect, setup?: (target: BattleArmy) => void) {
    const caster = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    const skill: EquippedSkill = {
      ...equippedFixture("The Leper King's Defiance"),
      effects: [effect],
    };
    caster.skills = [skill];
    caster.rage = 1000;
    setup?.(target);
    const state = makeBattle([caster, target], [[caster.id, target.id]]);
    castReadySkills(state, newTurnDamageLedger(), now, () => 1);
    return target.troopGroups[0]!.healthyCount;
  }

  it("leaves event-triggered effects to the combat loop", () => {
    expect(castWith(damage(linear(1000), { triggers: "on_evade" }))).toBe(1000);
  });

  it("lands an untriggered effect", () => {
    expect(castWith(damage(linear(1000)))).toBe(990);
  });

  it("holds a status-gated effect until the target has the status", () => {
    const gated = damage(linear(1000), { requiresStatuses: "slow" });

    expect(castWith(gated)).toBe(1000);
    expect(
      castWith(gated, (target) => applyStatus(target, "slow", 5, 40, now)),
    ).toBe(990);
  });
});

describe("damage over time application", () => {
  const now = 20_000;

  function hit(
    from: BattleArmy,
    to: BattleArmy,
    damage: number,
    isCrit = false,
  ): PairDamage {
    return {
      fromArmyId: from.id,
      toArmyId: to.id,
      damage,
      swings: [{ damage, isCrit, evaded: false, blocked: false }],
    };
  }

  function dose(
    victim: BattleArmy,
    flavor: "bleed" | "poison" | "burn",
    total = 100,
  ) {
    addDotStack(
      victim,
      {
        flavor,
        sourceArmyId: "src",
        skillId: `${flavor}-skill`,
        total,
        tickSeconds: 1,
        durationSeconds: 4,
      },
      now,
    );
  }

  it("a burn re-applied by the same source refreshes its single stack", () => {
    const victim = makeArmy({ healthyCount: 1000, health: 100 });
    dose(victim, "burn", 200);
    dose(victim, "burn", 200);
    dose(victim, "burn", 200);

    expect(victim.dots).toHaveLength(1);
    expect(victim.dots![0]!.remaining).toBe(600);
  });

  it("poison stacks to five per source, then folds into the newest", () => {
    const victim = makeArmy({ healthyCount: 1000, health: 100 });
    for (let count = 0; count < 7; count++) dose(victim, "poison");

    expect(victim.dots).toHaveLength(5);
    expect(victim.dots![4]!.remaining).toBe(300);
    expect(victim.dots![0]!.remaining).toBe(100);
  });

  it("bleeds from one source stack without a per-source cap", () => {
    const victim = makeArmy({ healthyCount: 1000, health: 100 });
    for (let count = 0; count < 10; count++) dose(victim, "bleed");

    expect(victim.dots).toHaveLength(10);
  });

  it("poison cuts healing received and burn cuts defense while they last", () => {
    const army = makeArmy({ healthyCount: 1000, health: 100 });
    expect(statMultiplier(army, "healingReceived", now)).toBe(1);
    expect(statMultiplier(army, "defense", now)).toBe(1);

    dose(army, "poison");
    dose(army, "poison");
    expect(statMultiplier(army, "healingReceived", now)).toBeCloseTo(0.75);
    expect(statMultiplier(army, "defense", now)).toBe(1);

    dose(army, "burn");
    expect(statMultiplier(army, "defense", now)).toBeCloseTo(0.9);

    expect(statMultiplier(army, "healingReceived", now + 10_000)).toBe(1);
    expect(statMultiplier(army, "defense", now + 10_000)).toBe(1);
  });

  it("Venomed Edge poisons on attack at its chance, for amount × ticks", () => {
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    attacker.skills = [equippedFixture("Venomed Edge")];
    const state = makeBattle([attacker, target], [[attacker.id, target.id]]);

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [hit(attacker, target, 500)],
      now,
      () => 0.99,
    );
    expect(target.dots ?? []).toHaveLength(0);

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [hit(attacker, target, 500)],
      now,
      () => 0,
    );
    const skill = attacker.skills[0]!;
    const perTick = resolveAmount(skill, skill.effects[0]!.amount);
    expect(target.dots).toHaveLength(1);
    expect(target.dots![0]!.flavor).toBe("poison");
    expect(target.dots![0]!.remaining).toBeCloseTo(perTick * 6);
    expect(target.dots![0]!.damageType).toBe("magical");
  });

  it("announces a passive's proc once per cooldown, and never on a missed roll", () => {
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    attacker.skills = [equippedFixture("Venomed Edge")];
    const state = makeBattle([attacker, target], [[attacker.id, target.id]]);
    const swing = (roll: number, at: number) =>
      fireCombatTriggers(
        state,
        newTurnDamageLedger(),
        [hit(attacker, target, 500)],
        at,
        () => roll,
      );

    swing(0.99, now);
    expect(attacker.newProcs ?? []).toHaveLength(0);

    swing(0, now);
    expect(attacker.newProcs).toEqual([
      {
        skillId: attacker.skills[0]!.skillId,
        skillName: attacker.skills[0]!.name,
      },
    ]);

    swing(0, now + 1_000);
    expect(attacker.newProcs).toHaveLength(1);
    swing(0, now + 3_500);
    expect(attacker.newProcs).toHaveLength(2);
  });

  it("puts every proc on the report even while its popup is cooling down", () => {
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    attacker.skills = [equippedFixture("Venomed Edge")];
    const state = makeBattle([attacker, target], [[attacker.id, target.id]]);
    state.currentTurn = 1;
    for (const at of [now, now + 100])
      fireCombatTriggers(
        state,
        newTurnDamageLedger(),
        [hit(attacker, target, 500)],
        at,
        () => 0,
      );

    expect(attacker.newProcs).toHaveLength(1);
    const lines = renderChronicle(state.chronicle, {
      armyId: target.id,
      nameOf: () => "X",
      isEnemy: () => true,
    }).map((line) => line.replace(/<[^>]+>/g, ""));
    expect(
      lines.some((line) => line.includes("poisoned") && line.endsWith("×2")),
    ).toBe(true);
  });

  it("Deep Wounds bleeds for a share of a critical swing, never a plain one", () => {
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    attacker.skills = [equippedFixture("Deep Wounds")];
    const state = makeBattle([attacker, target], [[attacker.id, target.id]]);

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [hit(attacker, target, 1000)],
      now,
      () => 0,
    );
    expect(target.dots ?? []).toHaveLength(0);

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [hit(attacker, target, 1000, true)],
      now,
      () => 0,
    );
    expect(target.dots).toHaveLength(1);
    expect(target.dots![0]!.flavor).toBe("bleed");
    expect(target.dots![0]!.remaining).toBeCloseTo(200);
  });

  it("Serpent's Blessing poisons on attack and heals the hurt ally from the ticks", () => {
    const cleopatra = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k1",
    });
    const ally = makeArmy({ healthyCount: 500, health: 10, kingdomId: "k1" });
    const enemy = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    cleopatra.skills = [equippedFixture("Serpent's Blessing")];
    ally.troopGroups[0]!.woundedCount = 100;
    ally.troopGroups[0]!.startingHealthyCount = 600;
    const state = makeBattle(
      [cleopatra, ally, enemy],
      [[cleopatra.id, enemy.id]],
    );

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [hit(cleopatra, enemy, 500)],
      now,
      () => 0,
    );
    expect(enemy.dots).toHaveLength(1);
    expect(enemy.dots![0]!.flavor).toBe("poison");

    const ledger = newTurnDamageLedger();
    tickDots(state, ledger, now + 6_000);

    expect(enemy.troopGroups[0]!.healthyCount).toBeLessThan(1000);
    expect(ally.troopGroups[0]!.healthyCount).toBeGreaterThan(500);
    expect(ledger.heals.get(ally.id)?.length ?? 0).toBeGreaterThan(0);
  });
});

describe("applyStatus", () => {
  it("times the status from the tick's clock", () => {
    const army = makeArmy({ healthyCount: 10 });
    applyStatus(army, "stun", 2, undefined, 5_000);
    expect(army.statuses[0]!.expiresAt).toBe(7_000);
  });
});

describe("combat event triggers", () => {
  const now = 50_000;

  function swing(
    overrides: Partial<{
      isCrit: boolean;
      evaded: boolean;
      blocked: boolean;
    }> = {},
  ) {
    return {
      damage: 1,
      isCrit: false,
      evaded: false,
      blocked: false,
      ...overrides,
    };
  }

  function pair(
    from: BattleArmy,
    to: BattleArmy,
    swings: ReturnType<typeof swing>[],
  ) {
    return {
      fromArmyId: from.id,
      toArmyId: to.id,
      damage: swings.length,
      swings,
    };
  }

  function withEffects(name: string, effects: SkillEffect[]): EquippedSkill {
    return { ...equippedFixture(name), effects };
  }

  it("rolls discrete evades at the defender's evasion chance", () => {
    const attacker = makeArmy({ healthyCount: 100 });
    const defender = makeArmy({ healthyCount: 100 });
    defender.rolls.evasionChance = 1;

    const [result] = computeTurnDamage(
      [attacker, defender],
      makeGraph([[attacker.id, defender.id]]),
      now,
      () => 1,
      () => 3,
      () => 0.5,
    ).filter((entry) => entry.fromArmyId === attacker.id);

    expect(result!.swings).toHaveLength(3);
    expect(result!.swings.every((entry) => entry.evaded)).toBe(true);
    expect(result!.swings.some((entry) => entry.blocked)).toBe(false);
  });

  it("Champion's Riposte counter-strikes whoever it evaded, and one more", () => {
    const lancelot = makeArmy({ healthyCount: 1000, health: 100 });
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    const bystander = makeArmy({ healthyCount: 500, health: 100 });
    lancelot.skills = [equippedFixture("Champion's Riposte")];
    const state = makeBattle(
      [lancelot, attacker, bystander],
      [
        [lancelot.id, attacker.id],
        [lancelot.id, bystander.id],
      ],
    );
    const ledger = newTurnDamageLedger();

    fireCombatTriggers(
      state,
      ledger,
      [pair(attacker, lancelot, [swing({ evaded: true })])],
      now,
    );

    expect(attacker.troopGroups[0]!.healthyCount).toBe(998);
    expect(bystander.troopGroups[0]!.healthyCount).toBe(498);
    expect(ledger.damageCredit.get(lancelot.id)).toBe(4);
  });

  it("Champion's Riposte also answers a block, but not a plain hit", () => {
    const lancelot = makeArmy({ healthyCount: 1000, health: 100 });
    const attacker = makeArmy({ healthyCount: 1000, health: 100 });
    lancelot.skills = [equippedFixture("Champion's Riposte")];
    const state = makeBattle(
      [lancelot, attacker],
      [[lancelot.id, attacker.id]],
    );

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [pair(attacker, lancelot, [swing()])],
      now,
    );
    expect(attacker.troopGroups[0]!.healthyCount).toBe(1000);

    fireCombatTriggers(
      state,
      newTurnDamageLedger(),
      [pair(attacker, lancelot, [swing({ blocked: true })])],
      now,
    );
    expect(attacker.troopGroups[0]!.healthyCount).toBe(998);
  });

  it("Champion's Riposte raises evasion and block every 5 seconds, for 2", () => {
    const lancelot = makeArmy({ healthyCount: 1000 });
    const enemy = makeArmy({ healthyCount: 1000 });
    lancelot.skills = [equippedFixture("Champion's Riposte")];
    const state = makeBattle([lancelot, enemy], [[lancelot.id, enemy.id]]);

    fireCombatTriggers(state, newTurnDamageLedger(), [], now);
    expect(lancelot.modifiers).toEqual([]);

    fireCombatTriggers(state, newTurnDamageLedger(), [], now + 4_999);
    expect(lancelot.modifiers).toEqual([]);

    fireCombatTriggers(state, newTurnDamageLedger(), [], now + 5_000);
    expect(lancelot.modifiers.map((modifier) => modifier.stat).sort()).toEqual([
      "blockChance",
      "evasionChance",
    ]);
    expect(lancelot.modifiers[0]!.expiresAt).toBe(now + 7_000);
  });

  it("Ardent Thrust is a guaranteed crit after a heal", () => {
    const lancelot = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    const enemy = makeArmy({ healthyCount: 1000, health: 100 });
    lancelot.skills = [equippedFixture("Ardent Thrust")];
    lancelot.rolls.critDamage = 2;
    const state = makeBattle([lancelot, enemy], [[lancelot.id, enemy.id]]);

    const healedLedger = newTurnDamageLedger();
    healedLedger.healed.add(lancelot.id);
    fireCombatTriggers(state, healedLedger, [], now);

    lancelot.rage = 1000;
    const ledger = newTurnDamageLedger();
    castReadySkills(state, ledger, now + 1_000, () => 1);

    expect(ledger.hits.get(enemy.id)![0]!.isCrit).toBe(true);
    expect(ledger.hits.get(enemy.id)![0]!.skill).toBe(true);
  });

  it("Ardent Thrust's window closes after its duration", () => {
    const lancelot = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    const enemy = makeArmy({ healthyCount: 1000, health: 100 });
    lancelot.skills = [equippedFixture("Ardent Thrust")];
    const state = makeBattle([lancelot, enemy], [[lancelot.id, enemy.id]]);

    const healedLedger = newTurnDamageLedger();
    healedLedger.healed.add(lancelot.id);
    fireCombatTriggers(state, healedLedger, [], now);

    lancelot.rage = 1000;
    const ledger = newTurnDamageLedger();
    castReadySkills(state, ledger, now + 2_000, () => 1);

    expect(ledger.hits.get(enemy.id)![0]!.isCrit).toBe(false);
  });

  it("checks a triggered effect's health threshold and status gates", () => {
    const army = makeArmy({ healthyCount: 1000, health: 100 });
    const enemy = makeArmy({ healthyCount: 1000, health: 100 });
    const lowHealthStrike = damage(linear(1000), {
      triggers: ["on_attack", "on_health_below"],
    });
    lowHealthStrike.healthThreshold = linear(50);
    const vsSlowed = damage(linear(1000), {
      triggers: "on_attack",
      requiresStatuses: "slow",
    });
    army.skills = [
      withEffects("Precision Calibration", [lowHealthStrike, vsSlowed]),
    ];
    const state = makeBattle([army, enemy], [[army.id, enemy.id]]);
    const attack = () =>
      fireCombatTriggers(
        state,
        newTurnDamageLedger(),
        [pair(army, enemy, [swing()])],
        now,
      );

    attack();
    expect(enemy.troopGroups[0]!.healthyCount).toBe(1000);

    applyStatus(enemy, "slow", 5, 40, now);
    attack();
    expect(enemy.troopGroups[0]!.healthyCount).toBe(990);

    army.troopGroups[0]!.healthyCount = 400;
    attack();
    expect(enemy.troopGroups[0]!.healthyCount).toBe(970);
  });
});

describe("commander attributes", () => {
  it("turns strength, dexterity and intelligence into linear bonuses", () => {
    const bonuses = attributeCombatBonuses({
      strength: 40,
      dexterity: 40,
      intelligence: 40,
    });
    expect(bonuses.normalDamageMultiplier).toBeCloseTo(
      1 + 40 * BATTLE_CONFIG.STRENGTH_NORMAL_DAMAGE_PER_POINT,
    );
    expect(bonuses.magicalDamageMultiplier).toBeCloseTo(
      1 + 40 * BATTLE_CONFIG.INTELLIGENCE_MAGICAL_DAMAGE_PER_POINT,
    );
    expect(bonuses.critChanceBonus).toBeCloseTo(
      40 * BATTLE_CONFIG.DEXTERITY_CRIT_CHANCE_PER_POINT,
    );
    expect(attributeCombatBonuses({})).toEqual(NEUTRAL_ATTRIBUTE_BONUSES);
  });

  it("strength scales normal attacks and nothing else", () => {
    const plain = makeArmy({ healthyCount: 100, attack: 50 });
    const strong = makeArmy({ healthyCount: 100, attack: 50 });
    strong.attributeBonuses = {
      normalDamageMultiplier: 1.5,
      magicalDamageMultiplier: 3,
      critChanceBonus: 0,
    };
    const plainTarget = makeArmy({ healthyCount: 100 });
    const strongTarget = makeArmy({ healthyCount: 100 });

    const plainPairs = computeTurnDamage(
      [plain, plainTarget],
      makeGraph([[plain.id, plainTarget.id]]),
      Date.now(),
    );
    const strongPairs = computeTurnDamage(
      [strong, strongTarget],
      makeGraph([[strong.id, strongTarget.id]]),
      Date.now(),
    );
    const plainDamage = plainPairs.find(
      (pair) => pair.fromArmyId === plain.id,
    )!.damage;
    const strongDamage = strongPairs.find(
      (pair) => pair.fromArmyId === strong.id,
    )!.damage;
    expect(plainDamage).toBeGreaterThan(0);
    expect(strongDamage).toBeCloseTo(plainDamage * 1.5, 6);
    expect(attributeDamageMultiplier(strong, "physical")).toBe(1);
    expect(attributeDamageMultiplier(strong, "magical")).toBe(3);
  });

  it("intelligence scales magical damage over time from its source", () => {
    const now = 100_000;
    const source = makeArmy({ healthyCount: 100, health: 100 });
    source.attributeBonuses = {
      normalDamageMultiplier: 1,
      magicalDamageMultiplier: 2,
      critChanceBonus: 0,
    };
    const victim = makeArmy({ healthyCount: 100, health: 100 });
    addDotStack(
      victim,
      {
        flavor: "poison",
        sourceArmyId: source.id,
        skillId: "test",
        total: 400,
        tickSeconds: 1,
        durationSeconds: 4,
      },
      now,
    );
    const state = makeBattle([source, victim], [[source.id, victim.id]]);
    const ledger = newTurnDamageLedger();
    tickDots(state, ledger, now + 1_000);
    expect(ledger.hits.get(victim.id)).toEqual([
      { amount: 2, hp: 200, type: "magical", isCrit: false, dot: "poison" },
    ]);
  });
});

describe("damage over time", () => {
  const now = 100_000;

  function bleedOn(victim: BattleArmy, source: BattleArmy, total = 400) {
    addDotStack(
      victim,
      {
        flavor: "bleed",
        sourceArmyId: source.id,
        skillId: "test",
        total,
        tickSeconds: 1,
        durationSeconds: 4,
      },
      now,
    );
  }

  it("pays a stack out evenly over its ticks, credited to its source", () => {
    const source = makeArmy({ healthyCount: 100, health: 100 });
    const victim = makeArmy({ healthyCount: 100, health: 100 });
    bleedOn(victim, source);
    const state = makeBattle([source, victim], [[source.id, victim.id]]);

    const ledger = newTurnDamageLedger();
    tickDots(state, ledger, now + 999);
    expect(victim.troopGroups[0]!.healthyCount).toBe(100);

    tickDots(state, ledger, now + 1_000);
    expect(victim.troopGroups[0]!.healthyCount).toBe(99);
    expect(ledger.hits.get(victim.id)).toEqual([
      { amount: 1, hp: 100, type: "physical", isCrit: false, dot: "bleed" },
    ]);
    expect(ledger.damageCredit.get(source.id)).toBe(1);

    tickDots(state, newTurnDamageLedger(), now + 4_000);
    expect(victim.troopGroups[0]!.healthyCount).toBe(96);
    expect(victim.dots).toEqual([]);
  });

  it("scales each tick by the victim's damageTaken at that moment", () => {
    const source = makeArmy({ healthyCount: 100, health: 100 });
    const victim = makeArmy({ healthyCount: 100, health: 100 });
    bleedOn(victim, source);
    addModifier(victim, "damageTaken", 100, 60, "exposed", now);
    const state = makeBattle([source, victim], [[source.id, victim.id]]);

    tickDots(state, newTurnDamageLedger(), now + 1_000);

    expect(victim.troopGroups[0]!.healthyCount).toBe(98);
  });

  it("folds stacks past the cap into the source's latest one", () => {
    const source = makeArmy({ healthyCount: 100 });
    const victim = makeArmy({ healthyCount: 100 });
    for (
      let index = 0;
      index < BATTLE_CONFIG.MAX_DOT_STACKS_PER_ARMY + 5;
      index++
    ) {
      bleedOn(victim, source, 100);
    }

    expect(victim.dots).toHaveLength(BATTLE_CONFIG.MAX_DOT_STACKS_PER_ARMY);
    const owed = victim.dots!.reduce((sum, stack) => sum + stack.remaining, 0);
    expect(owed).toBe(100 * (BATTLE_CONFIG.MAX_DOT_STACKS_PER_ARMY + 5));
  });

  function caster(skillNames: string[], options: { level?: number } = {}) {
    const army = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    army.skills = skillNames.map((name) => equippedFixture(name, options));
    army.rage = 1000;
    return army;
  }

  it("Piercing Bolt can leave a bleed on its target", () => {
    const bolt = caster(["Piercing Bolt"]);
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    const state = makeBattle([bolt, target], [[bolt.id, target.id]]);

    castReadySkills(state, newTurnDamageLedger(), now, () => 0);

    expect(target.dots).toHaveLength(1);
    expect(target.dots![0]!.remaining).toBeCloseTo(422.5);
    expect(target.dots![0]!.flavor).toBe("bleed");
  });

  it("Piercing Bolt's bleed respects its chance", () => {
    const bolt = caster(["Piercing Bolt"]);
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    const state = makeBattle([bolt, target], [[bolt.id, target.id]]);

    castReadySkills(state, newTurnDamageLedger(), now, () => 0.99);

    expect(target.dots ?? []).toEqual([]);
  });

  it("A Thousand Cuts turns a swing's crit bonus into a bleed", () => {
    const cutter = makeArmy({ healthyCount: 100 });
    const plain = makeArmy({ healthyCount: 100 });
    const target = makeArmy({ healthyCount: 100 });
    for (const army of [cutter, plain]) {
      army.rolls.critChance = 1;
      army.rolls.critDamage = 2;
    }
    cutter.skills = [equippedFixture("A Thousand Cuts")];
    const turn = (attacker: BattleArmy) =>
      computeTurnDamage(
        [attacker, target],
        makeGraph([[attacker.id, target.id]]),
        now,
        () => 1,
        () => 1,
        () => 0.5,
      ).find((entry) => entry.fromArmyId === attacker.id)!;

    const critting = turn(plain);
    const cutting = turn(cutter);

    expect(cutting.swings[0]!.isCrit).toBe(false);
    expect(cutting.damage).toBeLessThan(critting.damage);
    expect(cutting.damage + cutting.deferredDot!.amount).toBe(critting.damage);
    expect(cutting.deferredDot).toMatchObject({
      flavor: "bleed",
      durationSeconds: 60,
    });
  });

  it("A Thousand Cuts also defers a skill's crit", () => {
    const chiyome = caster(["The Leper King's Defiance", "A Thousand Cuts"]);
    chiyome.rolls.critChance = 1;
    chiyome.rolls.critDamage = 2;
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    const state = makeBattle([chiyome, target], [[chiyome.id, target.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 0);

    expect(ledger.hits.get(target.id)![0]!.isCrit).toBe(false);
    expect(target.dots![0]!.remaining).toBeCloseTo(608.25);
  });

  it("a deferred skill crit keeps the skill's intelligence scaling", () => {
    const deferredBleed = (magicalDamageMultiplier: number) => {
      const chiyome = caster(["Pitch Volley", "A Thousand Cuts"]);
      chiyome.rolls.critChance = 1;
      chiyome.rolls.critDamage = 2;
      chiyome.attributeBonuses = {
        normalDamageMultiplier: 1,
        magicalDamageMultiplier,
        critChanceBonus: 0,
      };
      const target = makeArmy({ healthyCount: 1000, health: 100 });
      const state = makeBattle([chiyome, target], [[chiyome.id, target.id]]);
      castReadySkills(state, newTurnDamageLedger(), now, () => 0);
      return target.dots!.find((stack) => stack.flavor === "bleed")!.remaining;
    };
    const plain = deferredBleed(1);
    expect(plain).toBeGreaterThan(0);
    expect(deferredBleed(2)).toBeCloseTo(plain * 2);
  });

  it("Overdose pulls bleeds forward into a hit now", () => {
    const chiyome = caster(["Overdose"]);
    const target = makeArmy({ healthyCount: 1000, health: 100 });
    addDotStack(
      target,
      {
        flavor: "bleed",
        sourceArmyId: chiyome.id,
        skillId: "cuts",
        total: 1000,
        tickSeconds: 1,
        durationSeconds: 10,
      },
      now,
    );
    addDotStack(
      target,
      {
        flavor: "poison",
        sourceArmyId: chiyome.id,
        skillId: "venom",
        total: 1000,
        tickSeconds: 1,
        durationSeconds: 10,
      },
      now,
    );
    const state = makeBattle([chiyome, target], [[chiyome.id, target.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 1);

    expect(target.troopGroups[0]!.healthyCount).toBe(999);
    expect(ledger.damageCredit.get(chiyome.id)).toBe(1);
    const bleed = target.dots!.find((stack) => stack.flavor === "bleed")!;
    const poison = target.dots!.find((stack) => stack.flavor === "poison")!;
    expect(bleed.remaining).toBeCloseTo(900);
    expect(poison.remaining).toBe(1000);
  });

  it("Serpent's Blessing heals the worst-hurt ally from poison damage only", () => {
    const cleopatra = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k1",
    });
    const ally = makeArmy({ healthyCount: 500, health: 100, kingdomId: "k1" });
    const enemy = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    cleopatra.skills = [equippedFixture("Serpent's Blessing")];
    ally.troopGroups[0]!.woundedCount = 100;
    ally.troopGroups[0]!.startingHealthyCount = 600;
    const state = makeBattle(
      [cleopatra, ally, enemy],
      [[cleopatra.id, enemy.id]],
    );
    const dose = (flavor: "poison" | "bleed") =>
      addDotStack(
        enemy,
        {
          flavor,
          sourceArmyId: cleopatra.id,
          skillId: "venom",
          total: 500,
          tickSeconds: 1,
          durationSeconds: 1,
        },
        now,
      );

    dose("bleed");
    tickDots(state, newTurnDamageLedger(), now + 1_000);
    expect(ally.troopGroups[0]!.healthyCount).toBe(500);

    dose("poison");
    const ledger = newTurnDamageLedger();
    tickDots(state, ledger, now + 1_000);

    expect(ally.troopGroups[0]!.healthyCount).toBe(502);
    expect(ledger.healed.has(ally.id)).toBe(true);
  });
});

describe("cleave", () => {
  const now = 200_000;

  function setup() {
    const spartacus = makeArmy({ healthyCount: 1000, health: 100 });
    const primary = makeArmy({ healthyCount: 1000, health: 100 });
    const second = makeArmy({ healthyCount: 900, health: 100 });
    const third = makeArmy({ healthyCount: 800, health: 100 });
    const fourth = makeArmy({ healthyCount: 700, health: 100 });
    spartacus.skills = [equippedFixture("Spacing Advantage")];
    const state = makeBattle(
      [spartacus, primary, second, third, fourth],
      [primary, second, third, fourth].map((army) => [spartacus.id, army.id]),
    );
    const hit = () =>
      fireCombatTriggers(
        state,
        newTurnDamageLedger(),
        [
          {
            fromArmyId: spartacus.id,
            toArmyId: primary.id,
            damage: 1000,
            swings: [
              { damage: 1000, isCrit: false, evaded: false, blocked: false },
            ],
          },
        ],
        now,
      );
    return { primary, second, third, fourth, hit };
  }

  it("does nothing unless the struck enemy is slowed", () => {
    const { second, hit } = setup();
    hit();
    expect(second.troopGroups[0]!.healthyCount).toBe(900);
  });

  it("strikes up to `targets` other enemies for a share of the swing", () => {
    const { primary, second, third, fourth, hit } = setup();
    applyStatus(primary, "slow", 5, 40, now);

    hit();

    expect(primary.troopGroups[0]!.healthyCount).toBe(1000);
    expect(second.troopGroups[0]!.healthyCount).toBe(898);
    expect(third.troopGroups[0]!.healthyCount).toBe(798);
    expect(fourth.troopGroups[0]!.healthyCount).toBe(700);
  });
});

describe("shields", () => {
  it("soak damage before any troop is hurt", () => {
    const army = makeArmy({ healthyCount: 100, health: 100 });
    army.shield = { amount: 250, expiresAt: Infinity };

    expect(applyCasualties(army, 200).totalDamageTaken).toBe(0);
    expect(army.shield.amount).toBe(50);

    applyCasualties(army, 250);
    expect(army.shield).toBeUndefined();
    expect(army.troopGroups[0]!.healthyCount).toBe(98);
  });

  it("are raised by a cast and stack", () => {
    const caster = makeArmy({ healthyCount: 100, npcId: "n1" });
    const enemy = makeArmy({ healthyCount: 100 });
    caster.skills = [
      {
        ...equippedFixture("The Leper King's Defiance"),
        targetType: "self",
        effects: [shield(linear(300))],
      },
    ];
    caster.shield = { amount: 100, expiresAt: Infinity };
    caster.rage = 1000;
    const state = makeBattle([caster, enemy], [[caster.id, enemy.id]]);

    castReadySkills(state, newTurnDamageLedger(), 1_000);

    expect(caster.shield).toEqual({ amount: 400, expiresAt: Infinity });
  });
});

describe("cavalry stats", () => {
  const now = 300_000;

  function turnDamage(attacker: BattleArmy, defender: BattleArmy): number {
    return computeTurnDamage(
      [attacker, defender],
      makeGraph([[attacker.id, defender.id]]),
      now,
      () => 1,
      () => 1,
      () => 0.5,
    ).find((entry) => entry.fromArmyId === attacker.id)!.damage;
  }

  it("cavalryAttack only raises cavalry's attack", () => {
    const target = () => makeArmy({ healthyCount: 1000 });
    const cavalry = makeArmy({ healthyCount: 1000, type: "cavalry" });
    const infantry = makeArmy({ healthyCount: 1000, type: "infantry" });
    const baseCavalry = turnDamage(cavalry, target());
    const baseInfantry = turnDamage(infantry, target());

    for (const army of [cavalry, infantry]) {
      addModifier(army, "cavalryAttack", 50, 60, "charge", now);
    }

    expect(turnDamage(cavalry, target())).toBeGreaterThan(baseCavalry);
    expect(turnDamage(infantry, target())).toBe(baseInfantry);
  });

  it("a cavalryDefense penalty makes cavalry take more damage", () => {
    const attacker = makeArmy({ healthyCount: 1000 });
    const cavalry = makeArmy({ healthyCount: 1000, type: "cavalry" });
    const before = turnDamage(attacker, cavalry);

    addModifier(cavalry, "cavalryDefense", -50, 60, "exposed", now);

    expect(turnDamage(attacker, cavalry)).toBeGreaterThan(before);
  });
});

describe("triggered rage", () => {
  const now = 400_000;

  function swingOf(
    overrides: Partial<{
      isCrit: boolean;
      evaded: boolean;
      blocked: boolean;
    }> = {},
  ) {
    return {
      damage: 10,
      isCrit: false,
      evaded: false,
      blocked: false,
      ...overrides,
    };
  }

  function rageKit(effects: SkillEffect[], level = 1): EquippedSkill[] {
    return [
      { ...equippedFixture("Precision Calibration", { level }), effects },
    ];
  }

  it("pays on_attack once per attack, however many enemies it splits across", () => {
    const army = makeArmy({ healthyCount: 1000 });
    const first = makeArmy({ healthyCount: 1000 });
    const second = makeArmy({ healthyCount: 500 });
    army.skills = rageKit([rage(linear(3), "on_attack")]);
    const state = makeBattle(
      [army, first, second],
      [
        [army.id, first.id],
        [army.id, second.id],
      ],
    );
    const ledger = newTurnDamageLedger();

    fireCombatTriggers(
      state,
      ledger,
      [
        {
          fromArmyId: army.id,
          toArmyId: first.id,
          damage: 20,
          swings: [swingOf(), swingOf()],
        },
        {
          fromArmyId: army.id,
          toArmyId: second.id,
          damage: 10,
          swings: [swingOf(), swingOf()],
        },
      ],
      now,
    );

    expect(ledger.triggeredRage.get(army.id)).toBe(6);
  });

  it("reads crits from the main target and sums every trigger an effect lists", () => {
    const army = makeArmy({ healthyCount: 1000 });
    const main = makeArmy({ healthyCount: 1000 });
    const side = makeArmy({ healthyCount: 500 });
    army.skills = rageKit([rage(linear(1), ["on_attack", "on_crit"])]);
    const state = makeBattle(
      [army, main, side],
      [
        [army.id, main.id],
        [army.id, side.id],
      ],
    );
    const ledger = newTurnDamageLedger();

    fireCombatTriggers(
      state,
      ledger,
      [
        {
          fromArmyId: army.id,
          toArmyId: main.id,
          damage: 20,
          swings: [swingOf({ isCrit: true }), swingOf()],
        },
        {
          fromArmyId: army.id,
          toArmyId: side.id,
          damage: 5,
          swings: [swingOf({ isCrit: true }), swingOf({ isCrit: true })],
        },
      ],
      now,
    );

    expect(ledger.triggeredRage.get(army.id)).toBe(3);
  });

  it("pays a defender's on_block per blocked swing", () => {
    const attacker = makeArmy({ healthyCount: 1000 });
    const defender = makeArmy({ healthyCount: 1000 });
    defender.skills = rageKit([rage(linear(2), "on_block")]);
    const state = makeBattle(
      [attacker, defender],
      [[attacker.id, defender.id]],
    );
    const ledger = newTurnDamageLedger();

    fireCombatTriggers(
      state,
      ledger,
      [
        {
          fromArmyId: attacker.id,
          toArmyId: defender.id,
          damage: 30,
          swings: [
            swingOf({ blocked: true }),
            swingOf(),
            swingOf({ blocked: true }),
          ],
        },
      ],
      now,
    );

    expect(ledger.triggeredRage.get(defender.id)).toBe(4);
  });

  it("scales with the skill level (Precision Calibration's crit rage)", () => {
    const helen = makeArmy({ healthyCount: 1000 });
    const enemy = makeArmy({ healthyCount: 1000 });
    helen.skills = [equippedFixture("Precision Calibration", { level: 5 })];
    const state = makeBattle([helen, enemy], [[helen.id, enemy.id]]);
    const ledger = newTurnDamageLedger();

    fireCombatTriggers(
      state,
      ledger,
      [
        {
          fromArmyId: helen.id,
          toArmyId: enemy.id,
          damage: 10,
          swings: [swingOf({ isCrit: true })],
        },
      ],
      now,
    );

    expect(ledger.triggeredRage.get(helen.id)).toBe(2);
  });

  it("Sovereign Grace's cast rage lands after the cast's own cost", () => {
    const guinevere = makeArmy({
      healthyCount: 1000,
      health: 100,
      npcId: "n1",
    });
    const enemy = makeArmy({ healthyCount: 1000, health: 100 });
    guinevere.skills = [equippedFixture("Sovereign Grace")];
    guinevere.rage = 1000;
    const state = makeBattle([guinevere, enemy], [[guinevere.id, enemy.id]]);

    const ledger = newTurnDamageLedger();
    castReadySkills(state, ledger, now, () => 1);

    expect(guinevere.rage).toBe(100);
    expect(ledger.triggeredRage.get(guinevere.id)).toBe(50);
  });
});

describe("cleanseArmy", () => {
  const now = 500_000;

  function debuffed() {
    const army = makeArmy({ healthyCount: 100 });
    applyStatus(army, "stun", 5, undefined, now);
    addDotStack(
      army,
      {
        flavor: "bleed",
        sourceArmyId: "x",
        skillId: "cuts",
        total: 500,
        tickSeconds: 1,
        durationSeconds: 10,
      },
      now,
    );
    addModifier(army, "defense", -10, 5, "shred", now, { harmful: true });
    addModifier(army, "damageTaken", -15, 5, "thorns", now);
    return army;
  }

  it("strips the worst first: control, then DoTs, then debuffs", () => {
    const army = debuffed();

    expect(cleanseArmy(army, 1, now)).toBe(1);
    expect(army.statuses).toEqual([]);
    expect(army.dots).toHaveLength(1);

    expect(cleanseArmy(army, 2, now)).toBe(2);
    expect(army.dots).toEqual([]);
    expect(army.modifiers.map((modifier) => modifier.skillId)).toEqual([
      "thorns",
    ]);
  });

  it("never strips buffs, even negative ones", () => {
    const army = debuffed();
    expect(cleanseArmy(army, 10, now)).toBe(3);
    expect(army.modifiers.map((modifier) => modifier.skillId)).toEqual([
      "thorns",
    ]);
  });

  it("narrows to one status when told", () => {
    const army = debuffed();
    expect(cleanseArmy(army, 5, now, "bleed")).toBe(1);
    expect(army.statuses).toHaveLength(1);
    expect(army.dots).toEqual([]);
  });
});

describe("support heals", () => {
  const now = 600_000;

  function wounded(kingdomId: string, healthy: number, wound: number) {
    const army = makeArmy({ healthyCount: healthy, health: 100, kingdomId });
    army.troopGroups[0]!.woundedCount = wound;
    army.troopGroups[0]!.startingHealthyCount = healthy + wound;
    return army;
  }

  it("records each heal for a popup", () => {
    const baldwin = makeArmy({ healthyCount: 1000, health: 100, npcId: "n1" });
    const enemy = makeArmy({ healthyCount: 1000, health: 100 });
    baldwin.troopGroups[0]!.woundedCount = 50;
    baldwin.skills = [equippedFixture("The Leper King's Defiance")];
    baldwin.rage = 1000;
    const state = makeBattle([baldwin, enemy], [[baldwin.id, enemy.id]]);
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 1);

    expect(ledger.heals.get(baldwin.id)).toEqual([5]);
    expect(ledger.healed.has(baldwin.id)).toBe(true);
  });

  it("Courtly Benediction heals, cleanses and shields its army and the worst-hurt ally every 4s", () => {
    const guinevere = wounded("k1", 900, 100);
    const hurtAlly = wounded("k1", 300, 700);
    const fineAlly = wounded("k1", 950, 50);
    const enemy = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    guinevere.skills = [equippedFixture("Courtly Benediction")];
    applyStatus(hurtAlly, "silence", 30, undefined, now);
    const state = makeBattle(
      [guinevere, hurtAlly, fineAlly, enemy],
      [[guinevere.id, enemy.id]],
    );

    fireCombatTriggers(state, newTurnDamageLedger(), [], now);
    const ledger = newTurnDamageLedger();
    fireCombatTriggers(state, ledger, [], now + 4_000);

    expect(ledger.heals.get(guinevere.id)).toEqual([1]);
    expect(ledger.heals.get(hurtAlly.id)).toEqual([1]);
    expect(ledger.heals.has(fineAlly.id)).toBe(false);
    expect(hasActiveStatus(hurtAlly, "silence", now + 4_000)).toBe(false);
    expect(guinevere.modifiers.map((modifier) => modifier.stat)).toEqual([
      "defense",
    ]);
    expect(hurtAlly.modifiers.map((modifier) => modifier.stat)).toEqual([
      "defense",
    ]);
    expect(fineAlly.modifiers).toEqual([]);
  });

  it("Sovereign Grace's cast heals the caster and up to four allies", () => {
    const caster = wounded("k1", 500, 500);
    const allies = [1, 2, 3, 4, 5].map(() => wounded("k1", 500, 500));
    const enemy = makeArmy({
      healthyCount: 1000,
      health: 100,
      kingdomId: "k2",
    });
    caster.skills = [equippedFixture("Sovereign Grace")];
    caster.rage = 1000;
    caster.pendingCastSkillId = caster.skills[0]!.skillId;
    const state = makeBattle(
      [caster, ...allies, enemy],
      [[caster.id, enemy.id]],
    );
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 1);

    const healed = [caster, ...allies].filter((army) =>
      ledger.heals.has(army.id),
    );
    expect(healed).toHaveLength(5);
    expect(ledger.heals.has(caster.id)).toBe(true);
  });
});

describe("support buffs", () => {
  const now = 700_000;

  it("Sovereign Grace buffs and charges every march it reaches", () => {
    const caster = makeArmy({
      healthyCount: 1000,
      kingdomId: "k1",
    });
    const allies = [1, 2, 3, 4, 5].map(() =>
      makeArmy({ healthyCount: 1000, kingdomId: "k1" }),
    );
    const enemy = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    caster.skills = [equippedFixture("Sovereign Grace")];
    caster.rage = 1000;
    caster.pendingCastSkillId = caster.skills[0]!.skillId;
    const state = makeBattle(
      [caster, ...allies, enemy],
      [[caster.id, enemy.id]],
    );
    const ledger = newTurnDamageLedger();

    castReadySkills(state, ledger, now, () => 1);

    const reached = [caster, ...allies].filter((army) =>
      army.modifiers.some((modifier) => modifier.stat === "attack"),
    );
    expect(reached).toHaveLength(5);
    expect(
      reached[0]!.modifiers.map((modifier) => modifier.stat).sort(),
    ).toEqual(["attack", "marchSpeed"]);
    for (const army of reached) {
      expect(ledger.triggeredRage.get(army.id)).toBe(50);
    }
    expect(enemy.modifiers).toEqual([]);
  });

  it("a buff without a range target stays on the caster", () => {
    const baldwin = makeArmy({
      healthyCount: 1000,
      kingdomId: "k1",
    });
    const ally = makeArmy({ healthyCount: 1000, kingdomId: "k1" });
    const enemy = makeArmy({ healthyCount: 1000, kingdomId: "k2" });
    baldwin.skills = [equippedFixture("The Leper King's Defiance")];
    baldwin.rage = 1000;
    baldwin.pendingCastSkillId = baldwin.skills[0]!.skillId;
    const state = makeBattle([baldwin, ally, enemy], [[baldwin.id, enemy.id]]);

    castReadySkills(state, newTurnDamageLedger(), now, () => 1);

    expect(baldwin.modifiers.map((modifier) => modifier.stat)).toEqual([
      "defense",
    ]);
    expect(ally.modifiers).toEqual([]);
  });
});

describe("topDamageKingdom", () => {
  it("picks the kingdom with the most damage summed across its armies", () => {
    const state = new BattleState();
    const npc = makeArmy({ npcId: "npc_camp", healthyCount: 100 });
    const firstOfA = makeArmy({ kingdomId: "A", healthyCount: 10 });
    const secondOfA = makeArmy({ kingdomId: "A", healthyCount: 10 });
    const loneB = makeArmy({ kingdomId: "B", healthyCount: 10 });
    state.armies.push(npc, firstOfA, secondOfA, loneB);
    state.recordDamageDealt(firstOfA.id, npc.id, 30);
    state.recordDamageDealt(secondOfA.id, npc.id, 30);
    state.recordDamageDealt(loneB.id, npc.id, 50);

    expect(topDamageKingdom(state, npc)).toBe("A");
  });

  it("breaks a tie in favour of the kingdom that engaged first", () => {
    const state = new BattleState();
    const npc = makeArmy({ npcId: "npc_camp", healthyCount: 100 });
    const early = makeArmy({ kingdomId: "Early", healthyCount: 10 });
    const late = makeArmy({ kingdomId: "Late", healthyCount: 10 });
    state.armies.push(npc, early, late);
    state.recordDamageDealt(late.id, npc.id, 40);
    state.recordDamageDealt(early.id, npc.id, 40);

    expect(topDamageKingdom(state, npc)).toBe("Early");
  });

  it("awards nobody when no kingdom landed a hit", () => {
    const state = new BattleState();
    const npc = makeArmy({ npcId: "npc_camp", healthyCount: 100 });
    state.armies.push(npc, makeArmy({ kingdomId: "A", healthyCount: 10 }));

    expect(topDamageKingdom(state, npc)).toBeNull();
  });
});

describe("powerDestroyedBy shares credit by damage dealt", () => {
  it("pays each attacker for the share of the losses it caused", () => {
    const victim = makeArmy({ id: "foe", kingdomId: "Y", healthyCount: 400 });
    const heavy = makeArmy({ id: "heavy", kingdomId: "X", healthyCount: 500 });
    const token = makeArmy({ id: "token", kingdomId: "X", healthyCount: 5 });
    const state = makeBattle(
      [victim, heavy, token],
      [
        ["foe", "heavy"],
        ["foe", "token"],
      ],
    );

    applyCasualties(victim, 20_000);
    state.recordDamageDealt(heavy.id, victim.id, 300);
    state.recordDamageDealt(token.id, victim.id, 100);

    const total =
      powerDestroyedBy(state, heavy) + powerDestroyedBy(state, token);
    expect(damageShare(state, heavy, victim)).toBeCloseTo(0.75);
    expect(powerDestroyedBy(state, heavy)).toBeCloseTo(total * 0.75);
    expect(powerDestroyedBy(state, token)).toBeCloseTo(total * 0.25);
  });

  it("pays nothing to an army that never landed a hit", () => {
    const victim = makeArmy({ id: "foe", kingdomId: "Y", healthyCount: 400 });
    const heavy = makeArmy({ id: "heavy", kingdomId: "X", healthyCount: 500 });
    const idle = makeArmy({ id: "idle", kingdomId: "X", healthyCount: 500 });
    const state = makeBattle(
      [victim, heavy, idle],
      [
        ["foe", "heavy"],
        ["foe", "idle"],
      ],
    );

    applyCasualties(victim, 20_000);
    state.recordDamageDealt(heavy.id, victim.id, 400);

    expect(powerDestroyedBy(state, idle)).toBe(0);
    expect(powerDestroyedBy(state, heavy)).toBeGreaterThan(0);
  });
});

describe("turn history", () => {
  it("keeps only the newest TURN_HISTORY_LIMIT turns", () => {
    const state = new BattleState();
    const limit = BATTLE_CONFIG.TURN_HISTORY_LIMIT;
    for (let turn = 1; turn <= limit + 25; turn++) {
      state.recordTurn({ turnNumber: turn, armies: [], casts: [] });
    }

    expect(state.turnHistory).toHaveLength(limit);
    expect(state.turnHistory[0]!.turnNumber).toBe(26);
    expect(state.turnHistory[limit - 1]!.turnNumber).toBe(limit + 25);
  });
});

describe("powerDestroyedBy against npcs", () => {
  it("counts nothing from an npc that survived the fight", () => {
    const npc = makeArmy({ id: "camp", npcId: "npc_camp", healthyCount: 500 });
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const state = makeBattle([npc, player], [["camp", "atk"]]);

    applyCasualties(npc, 20_000);

    expect(powerDestroyedBy(state, player)).toBe(0);
  });

  it("counts the npc's losses once it is killed", () => {
    const npc = makeArmy({ id: "camp", npcId: "npc_camp", healthyCount: 500 });
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const state = makeBattle([npc, player], [["camp", "atk"]]);

    applyCasualties(npc, 20_000);
    state.recordDamageDealt(player.id, npc.id, 500);
    npc.eliminated = true;

    expect(powerDestroyedBy(state, player)).toBeGreaterThan(0);
  });

  it("still counts an enemy march's losses while the npc survives", () => {
    const npc = makeArmy({ id: "camp", npcId: "npc_camp", healthyCount: 500 });
    const enemy = makeArmy({ id: "foe", kingdomId: "Y", healthyCount: 500 });
    const player = makeArmy({ id: "atk", kingdomId: "X", healthyCount: 500 });
    const state = makeBattle(
      [npc, enemy, player],
      [
        ["camp", "atk"],
        ["foe", "atk"],
      ],
    );

    applyCasualties(npc, 20_000);
    applyCasualties(enemy, 20_000);
    state.recordDamageDealt(player.id, npc.id, 500);
    state.recordDamageDealt(player.id, enemy.id, 500);
    const enemyOnly = makeBattle([enemy, player], [["foe", "atk"]]);
    enemyOnly.recordDamageDealt(player.id, enemy.id, 500);

    expect(powerDestroyedBy(state, player)).toBe(
      powerDestroyedBy(enemyOnly, player),
    );
    expect(powerDestroyedBy(state, player)).toBeGreaterThan(0);
  });
});

describe("Companion's Charge", () => {
  const now = 50_000;
  const noCrit = () => 0.99;

  function chargeBattle(from: { x: number; y: number }, payload = true) {
    const caster = makeArmy({
      healthyCount: 1000,
      health: 100,
      type: "cavalry",
      kingdomId: "k1",
    });
    const target = makeArmy({
      healthyCount: 5000,
      health: 100,
      kingdomId: "k2",
    });
    if (payload) caster.skills = [equippedFixture("Companion's Charge")];
    caster.pendingCharge = { targetId: target.id, from };
    target.rage = 500;
    const state = makeBattle([caster, target], [[caster.id, target.id]]);
    state.positionsThisTick.set(target.id, { x: 0, y: 0 });
    state.positionsThisTick.set(caster.id, { x: -3, y: 0 });
    state.facingByArmyId.set(target.id, 0);
    return { caster, target, state };
  }

  function troopsLost(army: BattleArmy): number {
    return army.troopGroups.reduce(
      (sum, group) => sum + group.startingHealthyCount - group.healthyCount,
      0,
    );
  }

  it("deals physical damage, as does the plain wedge strike", () => {
    const alexander = chargeBattle({ x: 1, y: 0 }).caster;
    const rider = chargeBattle({ x: 1, y: 0 }, false).caster;
    for (const army of [alexander, rider]) {
      const hits = chargePayloadOf(army).effects.filter(
        (effect) => effect.kind === "damage",
      );
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((effect) => effect.damageType === "physical")).toBe(
        true,
      );
    }
  });

  it("is no longer a rage cast", () => {
    const skill = equippedFixture("Companion's Charge");
    expect(skill.type).toBe("triggered");
    expect(skill.rageRequirement).toBe(0);
  });

  it("strikes head-on from where the wedge made contact", async () => {
    const { caster, target, state } = chargeBattle({ x: 1, y: 0 });
    await resolveChargeStrikes(state, newTurnDamageLedger(), now, noCrit);
    expect(target.rage).toBe(500);
    expect(troopsLost(target)).toBeGreaterThan(0);
    expect(caster.pendingCharge).toBeUndefined();
  });

  it("adds a flank strike and drains rage when it hit from behind", async () => {
    const front = chargeBattle({ x: 1, y: 0 });
    await resolveChargeStrikes(front.state, newTurnDamageLedger(), now, noCrit);
    const rear = chargeBattle({ x: -1, y: 0.2 });
    await resolveChargeStrikes(rear.state, newTurnDamageLedger(), now, noCrit);

    expect(rear.target.rage).toBe(400);
    expect(troopsLost(rear.target)).toBeGreaterThan(troopsLost(front.target));
    const lines = renderChronicle(rear.state.chronicle, {
      armyId: rear.target.id,
      nameOf: () => "X",
      isEnemy: () => true,
    }).map((line) => line.replace(/<[^>]+>/g, ""));
    expect(lines.some((line) => line.includes("charges through"))).toBe(true);
    expect(lines.some((line) => line.includes("from the flank"))).toBe(true);
    expect(lines.some((line) => line.includes("loses 100 Rage"))).toBe(true);
  });

  it("surges speed for 3s after the hit to carry him clear", async () => {
    const { caster, state } = chargeBattle({ x: 1, y: 0 });
    await resolveChargeStrikes(state, newTurnDamageLedger(), now, noCrit);

    expect(caster.paceBonusPercent).toBeCloseTo(30);
    expect(statPercent(caster, "skillDamage", now)).toBe(0);
    expect(combatSpeedMultiplier(caster.id, now)).toBe(1.3);
    expect(combatSpeedMultiplier(caster.id, now + 3_000)).toBe(1);
  });

  it("counts permanent march speed together with momentum speed", () => {
    const rider = makeArmy({ healthyCount: 1000, type: "cavalry" });
    rider.skills = [equippedFixture("Hammer's Momentum")];
    rider.standingSpeedPercent = 10;
    registerMomentum(rider.id, {
      since: new Date(now - 60_000).toISOString(),
      tickSeconds: 2,
      maxStacks: 10,
      speedPerStackPercent: 2,
    });
    const state = makeBattle([rider], []);

    refreshMomentum(state, now);

    expect(rider.paceBonusPercent).toBeCloseTo(32);
    expect(statPercent(rider, "chargeDamage", now)).toBeCloseTo(110);
  });

  it("hits harder with the speed he carried in, not the getaway burst", async () => {
    const plain = chargeBattle({ x: 1, y: 0 });
    await resolveChargeStrikes(plain.state, newTurnDamageLedger(), now, noCrit);

    const fast = chargeBattle({ x: 1, y: 0 });
    fullMomentum(fast.caster);
    await resolveChargeStrikes(fast.state, newTurnDamageLedger(), now, noCrit);

    const geared = chargeBattle({ x: 1, y: 0 });
    fullMomentum(geared.caster);
    geared.caster.standingSpeedPercent = 10;
    await resolveChargeStrikes(
      geared.state,
      newTurnDamageLedger(),
      now,
      noCrit,
    );

    const fastRatio = troopsLost(fast.target) / troopsLost(plain.target);
    expect(fastRatio).toBeGreaterThan(1.75);
    expect(fastRatio).toBeLessThan(1.85);
    const gearedRatio = troopsLost(geared.target) / troopsLost(plain.target);
    expect(gearedRatio).toBeGreaterThan(2.05);
    expect(gearedRatio).toBeLessThan(2.15);
  });

  function fullMomentum(army: BattleArmy): void {
    delete army.marchId;
    army.skills.push(equippedFixture("Hammer's Momentum"));
    registerMomentum(army.id, {
      since: new Date(now - 60_000).toISOString(),
      tickSeconds: 2,
      maxStacks: 10,
      speedPerStackPercent: 2,
    });
  }

  it("gives any other cavalry a plain wedge strike", async () => {
    const { target, state } = chargeBattle({ x: 1, y: 0 }, false);
    await resolveChargeStrikes(state, newTurnDamageLedger(), now, noCrit);
    expect(troopsLost(target)).toBeGreaterThan(0);
    expect(target.rage).toBe(500);
  });
});

describe("Hammer's Momentum on the report", () => {
  it("says when a hard turn sheds stacks", () => {
    const start = 80_000;
    const rider = makeArmy({
      healthyCount: 1000,
      health: 100,
      type: "cavalry",
      kingdomId: "k1",
    });
    const foe = makeArmy({ healthyCount: 1000, health: 100, kingdomId: "k2" });
    rider.skills = [equippedFixture("Hammer's Momentum")];
    registerMomentum(rider.id, {
      since: new Date(start).toISOString(),
      tickSeconds: 2,
      maxStacks: 10,
      speedPerStackPercent: 2,
    });
    const state = makeBattle([rider, foe], [[rider.id, foe.id]]);

    steerMomentum(rider.id, 0, start + 30_000);
    refreshMomentum(state, start + 30_000);
    steerMomentum(rider.id, Math.PI / 2, start + 30_500);
    refreshMomentum(state, start + 30_500);

    const lines = renderChronicle(state.chronicle, {
      armyId: rider.id,
      nameOf: () => "X",
      isEnemy: () => false,
    }).map((line) => line.replace(/<[^>]+>/g, ""));
    expect(lines.some((line) => line.includes("builds to 10 stacks"))).toBe(
      true,
    );
    expect(
      lines.some((line) => line.includes("falls to 5 stacks on a hard turn")),
    ).toBe(true);
  });
});

describe("outsideFrontArc", () => {
  it("counts anything beyond 60 degrees off the facing as a flank", () => {
    const target = { x: 0, y: 0 };
    expect(outsideFrontArc(0, target, { x: 1, y: 0.5 }, 60)).toBe(false);
    expect(outsideFrontArc(0, target, { x: 0, y: 1 }, 60)).toBe(true);
    expect(outsideFrontArc(0, target, { x: -1, y: 0 }, 60)).toBe(true);
  });
});
