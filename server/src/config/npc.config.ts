import type { npcTypeEnum } from "../db/schema.js";
import { resourceChestKey } from "./resource-chest.config.js";

export type NpcType = (typeof npcTypeEnum.enumValues)[number];
export type SpawnableNpcType = Exclude<NpcType, "dummy">;

export const NPC_MIN_TIER = 1;
export const NPC_MAX_TIER = 6;
export type NpcTier = 1 | 2 | 3 | 4 | 5 | 6;
export const NPC_VIEWPORT_MAX_WIDTH = 100;
export const NPC_VIEWPORT_MAX_HEIGHT = 100;
export const NPC_MIN_SPACING = 20;
export const NPC_KINGDOM_SAFE_RADIUS = 8;
export const NPC_STANDOFF_RADIUS = 0.75;
export const NPC_DEFEATED_RETENTION_HOURS = 24;
export const NPC_LEASH_RADIUS = 10;
export const NPC_RETURN_SPEED_MULTIPLIER = 2;
export const NPC_RETURN_FALLBACK_SPEED = 1;
export const NPC_WANDER_TICK_MS = 15_000;
export const NPC_WANDER_CHANCE = 0.35;
export const NPC_WANDER_MIN_SPACING = 2;
export const NPC_WANDER_BATCH = 40;
export const NPC_ROAM_DEFAULT_RADIUS = 4;
export const NPC_ROAM_DEFAULT_SPEED = 0.6;
export const ROAMING_NPC_TYPES: ReadonlySet<string> = new Set([
  "barbarian_horde",
  "warlord",
]);

export const NPC_KILL_LOOT = { quantity: 2 } as const;

export const NPC_LOOT_CHEST_BY_LEVEL: ReadonlyArray<{
  maxLevel: number;
  amount: number;
}> = [
  { maxLevel: 2, amount: 1_000 },
  { maxLevel: 4, amount: 10_000 },
  { maxLevel: 5, amount: 50_000 },
  { maxLevel: 7, amount: 100_000 },
  { maxLevel: 8, amount: 500_000 },
  { maxLevel: 9, amount: 1_000_000 },
  { maxLevel: Number.POSITIVE_INFINITY, amount: 5_000_000 },
];

export function npcLootItemKey(level: number): string {
  const tier =
    NPC_LOOT_CHEST_BY_LEVEL.find((entry) => level <= entry.maxLevel) ??
    NPC_LOOT_CHEST_BY_LEVEL[NPC_LOOT_CHEST_BY_LEVEL.length - 1]!;
  return resourceChestKey(tier.amount);
}

export const TIER_TYPE_POOL: Record<NpcTier, readonly SpawnableNpcType[]> = {
  1: ["barbarian_camp"],
  2: ["barbarian_camp", "barbarian_horde"],
  3: ["barbarian_camp", "barbarian_horde"],
  4: ["barbarian_horde", "warlord"],
  5: ["barbarian_horde", "warlord"],
  6: ["warlord"],
};
