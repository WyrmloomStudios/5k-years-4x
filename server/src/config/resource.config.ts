import { kingdoms, resourceEnum } from "../db/schema.js";

export type Resource = (typeof resourceEnum.enumValues)[number];
export const RESOURCE_KEYS = resourceEnum.enumValues;

export const RESOURCE_COLUMNS = {
  food: {
    column: kingdoms.food,
    perHour: kingdoms.foodPerHour,
  },
  wood: {
    column: kingdoms.wood,
    perHour: kingdoms.woodPerHour,
  },
  stone: {
    column: kingdoms.stone,
    perHour: kingdoms.stonePerHour,
  },
  iron: {
    column: kingdoms.iron,
    perHour: kingdoms.ironPerHour,
  },
} as const satisfies Record<Resource, { column: unknown; perHour: unknown }>;
