import { writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, it } from "vitest";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import { STATIC_TROOPS, type StaticTroop } from "../db/seeds/troops.js";
import {
  applyCasualties,
  computeTurnDamage,
  NEUTRAL_ROLLS,
  type BattleArmy,
  type EngagementGraph,
} from "./battle.service.js";
import { NEUTRAL_ATTACKS_PER_SECOND } from "./combat-stats.js";

let armySeq = 0;

interface GroupSpec {
  troop: StaticTroop;
  count: number;
  attackMult?: number;
  defenseMult?: number;
  healthMult?: number;
}

function findTroop(type: string, tier: number): StaticTroop {
  const troop = STATIC_TROOPS.find(
    (candidate) => candidate.type === type && candidate.tier === tier,
  );
  if (!troop) throw new Error(`no troop ${type} T${tier}`);
  return troop;
}

function buildArmy(kingdomId: string, groups: GroupSpec[]): BattleArmy {
  const armyId = `army_${++armySeq}`;
  return {
    id: armyId,
    marchId: armyId,
    kingdomId,
    troopGroups: groups.map((spec, index) => ({
      troopId: `${armyId}_g${index}`,
      name: spec.troop.name,
      type: spec.troop.type,
      faction: "orc",
      tier: 1,
      attack: Math.round(spec.troop.attack * (spec.attackMult ?? 1)),
      defense: Math.round(spec.troop.defense * (spec.defenseMult ?? 1)),
      health: Math.round(spec.troop.health * (spec.healthMult ?? 1)),
      power: spec.troop.power,
      attackRange: (spec.troop as { attackRange?: number }).attackRange ?? 1,
      rolls: {
        hitChance: spec.troop.hitChance,
        evasionChance: spec.troop.evasionChance,
        blockChance: spec.troop.blockChance,
        critChance: spec.troop.critChance,
        critDamage: spec.troop.critDamage,
      },
      healthyCount: spec.count,
      woundedCount: 0,
      damageCarry: 0,
      healCarry: 0,
      startingHealthyCount: spec.count,
      startingWoundedCount: 0,
    })),
    rolls: { ...NEUTRAL_ROLLS },
    statuses: [],
    skills: [],
    modifiers: [],
    invulnerable: false,
    harmless: false,
    eliminated: false,
    disengaged: false,
    troopsDirty: false,
    killsDealt: 0,
    woundedDealt: 0,
    rage: 0,
    attacksPerSecond: NEUTRAL_ATTACKS_PER_SECOND,
    attackSpeedMultiplier: 1,
    attackCredit: 0,
    standoffRadius: 1,
  };
}

function sumHealthy(army: BattleArmy): number {
  return army.troopGroups.reduce((sum, group) => sum + group.healthyCount, 0);
}

function startingCount(army: BattleArmy): number {
  return army.troopGroups.reduce(
    (sum, group) => sum + group.startingHealthyCount,
    0,
  );
}

interface DuelResult {
  turns: number;
  stalledTurns: number;
  firstHealthy: number;
  secondHealthy: number;
}

function runDuel(
  first: BattleArmy,
  second: BattleArmy,
  withFatigue: boolean,
  maxTurns: number,
): DuelResult {
  const armies = [first, second];
  const armyById = new Map(armies.map((army) => [army.id, army]));
  const graph: EngagementGraph = new Map();
  graph.set(first.id, new Set([second.id]));
  graph.set(second.id, new Set([first.id]));
  let stalledTurns = 0;

  for (let turn = 1; turn <= maxTurns; turn++) {
    const fatigue = withFatigue
      ? 1 + stalledTurns * BATTLE_CONFIG.STALL_FATIGUE_RAMP_PER_SECOND
      : 1;
    const pairs = computeTurnDamage(armies, graph, Date.now(), () => fatigue);

    const poolBefore = sumHealthy(first) + sumHealthy(second);
    let bodiesLost = 0;
    const incomingByArmyId = new Map<string, number>();
    for (const pair of pairs) {
      incomingByArmyId.set(
        pair.toArmyId,
        (incomingByArmyId.get(pair.toArmyId) ?? 0) + pair.damage,
      );
    }
    for (const [armyId, incomingDamage] of incomingByArmyId) {
      bodiesLost += applyCasualties(
        armyById.get(armyId)!,
        incomingDamage,
      ).totalDamageTaken;
    }
    const threshold = Math.max(
      1,
      BATTLE_CONFIG.STALL_CASUALTY_FRACTION_PER_SECOND * poolBefore,
    );
    if (bodiesLost < threshold) stalledTurns += 1;

    if (armies.some((army) => sumHealthy(army) === 0)) {
      return {
        turns: turn,
        stalledTurns,
        firstHealthy: sumHealthy(first),
        secondHealthy: sumHealthy(second),
      };
    }
  }
  return {
    turns: -1,
    stalledTurns,
    firstHealthy: sumHealthy(first),
    secondHealthy: sumHealthy(second),
  };
}

function formatDuration(turns: number): string {
  const seconds = turns * BATTLE_CONFIG.TICK_SECONDS;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatLosses(army: BattleArmy, healthyAfter: number): string {
  const start = startingCount(army);
  const lost = start - healthyAfter;
  const percent = Math.round((lost / start) * 100);
  return `${lost}/${start} (${percent}%)`;
}

interface Scenario {
  label: string;
  buildFirst: () => { name: string; army: BattleArmy };
  buildSecond: () => { name: string; army: BattleArmy };
}

function side(
  name: string,
  kingdomId: string,
  groups: GroupSpec[],
): () => { name: string; army: BattleArmy } {
  return () => ({ name, army: buildArmy(kingdomId, groups) });
}

describe.runIf(Boolean(process.env.RUN_BATTLE_SIM))(
  "battle sims with seeded troops",
  () => {
    it("runs the matchup table", () => {
      const infantry1 = findTroop("infantry", 1);
      const archer1 = findTroop("archer", 1);
      const cavalry1 = findTroop("cavalry", 1);
      const spearmen1 = findTroop("spearmen", 1);
      const siege1 = findTroop("siege", 1);
      const infantry3 = findTroop("infantry", 3);
      const infantry5 = findTroop("infantry", 5);
      const infantry7 = findTroop("infantry", 7);

      const mixed = (per: number): GroupSpec[] => [
        { troop: infantry1, count: per },
        { troop: archer1, count: per },
        { troop: cavalry1, count: per },
        { troop: spearmen1, count: per },
      ];

      const scenarios: Scenario[] = [
        {
          label: "MIRROR infantry 10k v 10k",
          buildFirst: side("infantry", "A", [
            { troop: infantry1, count: 10_000 },
          ]),
          buildSecond: side("infantry", "B", [
            { troop: infantry1, count: 10_000 },
          ]),
        },
        {
          label: "MIRROR archers 10k v 10k",
          buildFirst: side("archers", "A", [{ troop: archer1, count: 10_000 }]),
          buildSecond: side("archers", "B", [
            { troop: archer1, count: 10_000 },
          ]),
        },
        {
          label: "MIRROR cavalry 10k v 10k",
          buildFirst: side("cavalry", "A", [
            { troop: cavalry1, count: 10_000 },
          ]),
          buildSecond: side("cavalry", "B", [
            { troop: cavalry1, count: 10_000 },
          ]),
        },
        {
          label: "MIRROR spearmen 10k v 10k",
          buildFirst: side("spearmen", "A", [
            { troop: spearmen1, count: 10_000 },
          ]),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "MIRROR siege 1k v 1k",
          buildFirst: side("siege", "A", [{ troop: siege1, count: 1_000 }]),
          buildSecond: side("siege", "B", [{ troop: siege1, count: 1_000 }]),
        },
        {
          label: "MIRROR mixed(4x2.5k) v mixed",
          buildFirst: side("mixed", "A", mixed(2_500)),
          buildSecond: side("mixed", "B", mixed(2_500)),
        },
        {
          label: "infantry v archers",
          buildFirst: side("infantry", "A", [
            { troop: infantry1, count: 10_000 },
          ]),
          buildSecond: side("archers", "B", [
            { troop: archer1, count: 10_000 },
          ]),
        },
        {
          label: "infantry v cavalry",
          buildFirst: side("infantry", "A", [
            { troop: infantry1, count: 10_000 },
          ]),
          buildSecond: side("cavalry", "B", [
            { troop: cavalry1, count: 10_000 },
          ]),
        },
        {
          label: "infantry v spearmen",
          buildFirst: side("infantry", "A", [
            { troop: infantry1, count: 10_000 },
          ]),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "archers v cavalry",
          buildFirst: side("archers", "A", [{ troop: archer1, count: 10_000 }]),
          buildSecond: side("cavalry", "B", [
            { troop: cavalry1, count: 10_000 },
          ]),
        },
        {
          label: "archers v spearmen",
          buildFirst: side("archers", "A", [{ troop: archer1, count: 10_000 }]),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "cavalry v spearmen",
          buildFirst: side("cavalry", "A", [
            { troop: cavalry1, count: 10_000 },
          ]),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "mixed v spearmen wall",
          buildFirst: side("mixed", "A", mixed(2_500)),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "spear5k+arch5k v infantry 10k",
          buildFirst: side("screen comp", "A", [
            { troop: spearmen1, count: 5_000 },
            { troop: archer1, count: 5_000 },
          ]),
          buildSecond: side("infantry", "B", [
            { troop: infantry1, count: 10_000 },
          ]),
        },
        {
          label: "spear5k+arch5k v cavalry 10k",
          buildFirst: side("screen comp", "A", [
            { troop: spearmen1, count: 5_000 },
            { troop: archer1, count: 5_000 },
          ]),
          buildSecond: side("cavalry", "B", [
            { troop: cavalry1, count: 10_000 },
          ]),
        },
        {
          label: "inf5k+arch5k v spearmen 10k",
          buildFirst: side("inf+arch", "A", [
            { troop: infantry1, count: 5_000 },
            { troop: archer1, count: 5_000 },
          ]),
          buildSecond: side("spearmen", "B", [
            { troop: spearmen1, count: 10_000 },
          ]),
        },
        {
          label: "T3 v T1 infantry 5k v 5k",
          buildFirst: side("T3", "A", [{ troop: infantry3, count: 5_000 }]),
          buildSecond: side("T1", "B", [{ troop: infantry1, count: 5_000 }]),
        },
        {
          label: "T5 v T1 infantry 5k v 5k",
          buildFirst: side("T5", "A", [{ troop: infantry5, count: 5_000 }]),
          buildSecond: side("T1", "B", [{ troop: infantry1, count: 5_000 }]),
        },
        {
          label: "T7 v T1 infantry 5k v 5k",
          buildFirst: side("T7", "A", [{ troop: infantry7, count: 5_000 }]),
          buildSecond: side("T1", "B", [{ troop: infantry1, count: 5_000 }]),
        },
        {
          label: "equal-power T7 1k v T1 4.8k",
          buildFirst: side("T7", "A", [{ troop: infantry7, count: 1_000 }]),
          buildSecond: side("T1", "B", [{ troop: infantry1, count: 4_830 }]),
        },
        {
          label: "spear mirror, both +25% def",
          buildFirst: side("spear+def", "A", [
            { troop: spearmen1, count: 10_000, defenseMult: 1.25 },
          ]),
          buildSecond: side("spear+def", "B", [
            { troop: spearmen1, count: 10_000, defenseMult: 1.25 },
          ]),
        },
        {
          label: "spear +25% atk v +25% def",
          buildFirst: side("spear+atk", "A", [
            { troop: spearmen1, count: 10_000, attackMult: 1.25 },
          ]),
          buildSecond: side("spear+def", "B", [
            { troop: spearmen1, count: 10_000, defenseMult: 1.25 },
          ]),
        },
        {
          label: "T5 doomstack 10k v camp 500",
          buildFirst: side("doomstack", "A", [
            { troop: infantry5, count: 10_000 },
          ]),
          buildSecond: side("camp", "B", mixed(125)),
        },
      ];

      const rows: string[][] = [
        [
          "matchup",
          "turns",
          "time",
          "winner",
          "A losses",
          "B losses",
          "stalled",
          "no-fatigue turns",
        ],
      ];

      for (const scenario of scenarios) {
        const withFirst = scenario.buildFirst();
        const withSecond = scenario.buildSecond();
        const result = runDuel(withFirst.army, withSecond.army, true, 3_000);

        const rawFirst = scenario.buildFirst();
        const rawSecond = scenario.buildSecond();
        const natural = runDuel(rawFirst.army, rawSecond.army, false, 5_000);

        const winner =
          result.firstHealthy > 0 && result.secondHealthy > 0
            ? "unresolved"
            : result.firstHealthy > 0
              ? withFirst.name
              : result.secondHealthy > 0
                ? withSecond.name
                : "mutual wipe";

        rows.push([
          scenario.label,
          result.turns === -1 ? ">3000" : String(result.turns),
          result.turns === -1 ? "-" : formatDuration(result.turns),
          winner,
          formatLosses(withFirst.army, result.firstHealthy),
          formatLosses(withSecond.army, result.secondHealthy),
          String(result.stalledTurns),
          natural.turns === -1 ? ">5000" : String(natural.turns),
        ]);
      }

      const widths = rows[0]!.map((_, col) =>
        Math.max(...rows.map((row) => row[col]!.length)),
      );
      const table = rows
        .map((row) =>
          row.map((cell, col) => cell.padEnd(widths[col]! + 2)).join(""),
        )
        .join("\n");
      writeFileSync(join(tmpdir(), "battle-sim-results.txt"), table);
    });
  },
);
