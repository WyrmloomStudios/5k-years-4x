import type { factionEnum, troopTypeEnum } from "../schema.js";

export type TroopType = (typeof troopTypeEnum.enumValues)[number];
export type Faction = (typeof factionEnum.enumValues)[number];

export interface StaticTroop {
  name: string;
  type: TroopType;
  faction: Faction;
  tier: number;
  iconKey: string;
  fullImageKey: string;
  health: number;
  attack: number;
  defense: number;
  attackRange: number;
  load: number;
  speed: number;
  power: number;
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  critChance: number;
  critDamage: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  foodCost: number;
  trainingSeconds: number;
}

const STAT_GROWTH_PER_TIER = 1.3;
const POWER_GROWTH_PER_TIER = 1.3;
const COST_GROWTH_PER_TIER = 1.45;
const TRAINING_GROWTH_PER_TIER = 1.4;

interface TroopLineBase {
  health: number;
  attack: number;
  defense: number;
  attackRange: number;
  load: number;
  speed: number;
  power: number;
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  critChance: number;
  critDamage: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  foodCost: number;
  trainingSeconds: number;
}

type TroopTierOverrides = Readonly<
  Record<
    number,
    Partial<Omit<StaticTroop, "name" | "type" | "faction" | "tier">>
  >
>;

function buildTroopLine(
  faction: Faction,
  type: TroopType,
  tierNames: readonly string[],
  base: TroopLineBase,
  tierOverrides: TroopTierOverrides = {},
): StaticTroop[] {
  return tierNames.map((name, index) => {
    const tier = index + 1;
    const statScale = STAT_GROWTH_PER_TIER ** index;
    const powerScale = POWER_GROWTH_PER_TIER ** index;
    const costScale = COST_GROWTH_PER_TIER ** index;
    const trainingScale = TRAINING_GROWTH_PER_TIER ** index;
    return {
      name,
      type,
      faction,
      tier,
      iconKey: `${faction}_${type}_t${tier}`,
      fullImageKey: `${faction}_${type}_t${tier}_full`,
      health: Math.round(base.health * statScale),
      attack: Math.round(base.attack * statScale),
      defense: Math.round(base.defense * statScale),
      attackRange: base.attackRange,
      load: base.load,
      speed: base.speed,
      power: Math.round(base.power * powerScale),
      hitChance: base.hitChance,
      evasionChance: base.evasionChance,
      blockChance: base.blockChance,
      critChance: base.critChance,
      critDamage: base.critDamage,
      woodCost: Math.round(base.woodCost * costScale),
      stoneCost: Math.round(base.stoneCost * costScale),
      goldCost: Math.round(base.goldCost * costScale),
      foodCost: Math.round(base.foodCost * costScale),
      trainingSeconds: Math.round(base.trainingSeconds * trainingScale),
      ...tierOverrides[tier],
    };
  });
}

const ARCHER_LINE_BASE: TroopLineBase = {
  health: 50,
  attack: 16,
  defense: 3,
  attackRange: 8,
  load: 9,
  speed: 1.0,
  power: 6,
  hitChance: 1.0,
  evasionChance: 0.05,
  blockChance: 0.0,
  critChance: 0.08,
  critDamage: 1.5,
  woodCost: 40,
  stoneCost: 0,
  goldCost: 0,
  foodCost: 25,
  trainingSeconds: 15,
};

const CAVALRY_LINE_BASE: TroopLineBase = {
  health: 70,
  attack: 14,
  defense: 5,
  attackRange: 1,
  load: 8,
  speed: 1.3,
  power: 8,
  hitChance: 1.0,
  evasionChance: 0.1,
  blockChance: 0.02,
  critChance: 0.05,
  critDamage: 1.5,
  woodCost: 30,
  stoneCost: 0,
  goldCost: 5,
  foodCost: 40,
  trainingSeconds: 20,
};

const SPEARMEN_LINE_BASE: TroopLineBase = {
  health: 85,
  attack: 9,
  defense: 13,
  attackRange: 2,
  load: 10,
  speed: 0.7,
  power: 7,
  hitChance: 1.0,
  evasionChance: 0.04,
  blockChance: 0.1,
  critChance: 0.03,
  critDamage: 1.5,
  woodCost: 20,
  stoneCost: 0,
  goldCost: 0,
  foodCost: 20,
  trainingSeconds: 12,
};

const INFANTRY_LINE_BASE: TroopLineBase = {
  health: 75,
  attack: 15,
  defense: 7,
  attackRange: 1,
  load: 10,
  speed: 0.8,
  power: 7,
  hitChance: 1.0,
  evasionChance: 0.02,
  blockChance: 0.15,
  critChance: 0.02,
  critDamage: 1.5,
  woodCost: 15,
  stoneCost: 0,
  goldCost: 0,
  foodCost: 15,
  trainingSeconds: 14,
};

const SIEGE_LINE_BASE: TroopLineBase = {
  health: 250,
  attack: 65,
  defense: 14,
  attackRange: 6,
  load: 25,
  speed: 0.5,
  power: 35,
  hitChance: 1.0,
  evasionChance: 0.0,
  blockChance: 0.0,
  critChance: 0.02,
  critDamage: 1.5,
  woodCost: 150,
  stoneCost: 0,
  goldCost: 0,
  foodCost: 10,
  trainingSeconds: 10,
};

const ORC_INFANTRY_LINE = buildTroopLine(
  "orc",
  "infantry",
  [
    "Sluggers",
    "Gutstomper",
    "Mud Fangs",
    "Ragemaul",
    "Shattermaws",
    "Warchurners",
    "Mawborn",
  ],
  INFANTRY_LINE_BASE,
);

const ORC_ARCHER_LINE = buildTroopLine(
  "orc",
  "archer",
  [
    "Rock Slinger",
    "Splinter Fang",
    "Gorequiver",
    "Rotfang Sniper",
    "Roteye Stalker",
    "Doomfletcher",
    "Black Maw Quiver",
  ],
  ARCHER_LINE_BASE,
);

const ORC_CAVALRY_LINE = buildTroopLine(
  "orc",
  "cavalry",
  [
    "Decoy",
    "Gorehogs",
    "Tuskbreaker",
    "Doomtusk Rider",
    "Ruin Rider",
    "Hellboar",
    "Warborn Sons",
  ],
  CAVALRY_LINE_BASE,
);

const ORC_SPEARMEN_LINE = buildTroopLine(
  "orc",
  "spearmen",
  [
    "Stickers",
    "Meat Shields",
    "Snarlfang",
    "Brasstusk",
    "Spinepiercer",
    "Doomclad",
    "Hellfangs",
  ],
  SPEARMEN_LINE_BASE,
);

const ORC_SIEGE_LINE = buildTroopLine(
  "orc",
  "siege",
  ["Siege Engine"],
  SIEGE_LINE_BASE,
);

const HUMAN_INFANTRY_LINE = buildTroopLine(
  "human",
  "infantry",
  [
    "Militia Swordsmen",
    "Skirmishers",
    "Lightfoot Skirmishers",
    "Light Bound Skirmishers",
    "Judicator's Hand",
    "Dawnbringers",
    "Aetherial Talons",
  ],
  INFANTRY_LINE_BASE,
);

const HUMAN_ARCHER_LINE = buildTroopLine(
  "human",
  "archer",
  [
    "Hunters",
    "Longbowmen",
    "Sentinel Archers",
    "Lions' Talons",
    "Judicator's Eyes",
    "Eclipsing Archers",
    "Celestial Wardens",
  ],
  ARCHER_LINE_BASE,
);

const HUMAN_CAVALRY_LINE = buildTroopLine(
  "human",
  "cavalry",
  [
    "Militia Riders",
    "Mounted Patrol",
    "Iron Hooves",
    "Sunriders",
    "Silvercrest Cavalry",
    "Divine Hoof",
    "Celestial Dragoons",
  ],
  CAVALRY_LINE_BASE,
);

const HUMAN_SPEARMEN_LINE = buildTroopLine(
  "human",
  "spearmen",
  [
    "Levy Spearmen",
    "Halberdiers",
    "Sunward Pike",
    "Lions' Reach",
    "Judicator's Guard",
    "Lionsworn Phalanx",
    "Radiant Phalanx",
  ],
  SPEARMEN_LINE_BASE,
);

const HUMAN_SIEGE_LINE = buildTroopLine(
  "human",
  "siege",
  ["Trebuchet"],
  SIEGE_LINE_BASE,
);

export const STATIC_TROOPS: readonly StaticTroop[] = [
  ...ORC_SIEGE_LINE,
  ...ORC_INFANTRY_LINE,
  ...ORC_ARCHER_LINE,
  ...ORC_CAVALRY_LINE,
  ...ORC_SPEARMEN_LINE,
  ...HUMAN_SIEGE_LINE,
  ...HUMAN_INFANTRY_LINE,
  ...HUMAN_ARCHER_LINE,
  ...HUMAN_CAVALRY_LINE,
  ...HUMAN_SPEARMEN_LINE,
];
