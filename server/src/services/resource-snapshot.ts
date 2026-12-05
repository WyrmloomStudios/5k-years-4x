import type { kingdoms } from "../db/schema.js";

type KingdomRow = typeof kingdoms.$inferSelect;

export interface ResourceSnapshot {
  kingdomId: string;

  food: number;
  wood: number;
  stone: number;
  iron: number;
  gold: number;

  foodPerHour: number;
  woodPerHour: number;
  stonePerHour: number;
  ironPerHour: number;
  goldPerHour: number;

  serverTime: string;
}

export function buildResourceSnapshot(k: KingdomRow): ResourceSnapshot {
  return {
    kingdomId: k.id,

    food: k.food,
    wood: k.wood,
    stone: k.stone,
    iron: k.iron,
    gold: k.gold,

    foodPerHour: k.foodPerHour,
    woodPerHour: k.woodPerHour,
    stonePerHour: k.stonePerHour,
    ironPerHour: k.ironPerHour,
    goldPerHour: k.goldPerHour,

    serverTime: k.resourcesLastCalculatedAt.toISOString(),
  };
}
