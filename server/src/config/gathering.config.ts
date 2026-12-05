import { kingdoms } from "../db/schema.js";
import type { ResourceKey } from "./resource-node.config.js";

export const RESOURCE_WEIGHT: Record<ResourceKey, number> = {
  food: 1,
  wood: 1,
  stone: 1.5,
  iron: 2,
  gold: 4,
};

export const KINGDOM_RESOURCE_COLUMN = {
  food: kingdoms.food,
  wood: kingdoms.wood,
  stone: kingdoms.stone,
  iron: kingdoms.iron,
  gold: kingdoms.gold,
} as const satisfies Record<ResourceKey, unknown>;

export const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export function carryableAmount(
  carryLoad: number,
  resource: ResourceKey,
): number {
  return Math.max(0, Math.floor(carryLoad / RESOURCE_WEIGHT[resource]));
}

export function isResourceKey(
  value: string | null | undefined,
): value is ResourceKey {
  return value != null && value in RESOURCE_WEIGHT;
}
