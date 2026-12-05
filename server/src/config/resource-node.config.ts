import { KINGDOM_CLEAR_RADIUS } from "./kingdom.config.js";

export const RESOURCE_NODE_SUBTYPES = [
  "farmland",
  "lumber_camp",
  "quarry",
  "iron_vein",
  "gold_deposit",
] as const;
export type ResourceNodeSubtype = (typeof RESOURCE_NODE_SUBTYPES)[number];

export const RESOURCE_NODE_MIN_TIER = 1;
export const RESOURCE_NODE_MAX_TIER = 6;
export type ResourceNodeTier = 1 | 2 | 3 | 4 | 5 | 6;

export const MATERIAL_GRADES = [
  "salvaged",
  "serviceable",
  "quality",
  "superior",
  "flawless",
] as const;
export type MaterialGrade = (typeof MATERIAL_GRADES)[number];

export const MAX_GATHERED_GRADE: MaterialGrade = "superior";

export const NODE_RESOURCE = {
  farmland: "food",
  lumber_camp: "wood",
  quarry: "stone",
  iron_vein: "iron",
  gold_deposit: "gold",
} as const satisfies Record<ResourceNodeSubtype, string>;

export type ResourceKey = (typeof NODE_RESOURCE)[ResourceNodeSubtype];
export const TIER_MULTIPLIER: Record<ResourceNodeTier, number> = {
  1: 1.0,
  2: 1.75,
  3: 2.75,
  4: 4.0,
  5: 5.75,
  6: 8.0,
};

export const TIER_GRADE_WEIGHTS: Record<
  ResourceNodeTier,
  Record<MaterialGrade, number>
> = {
  1: { salvaged: 75, serviceable: 25, quality: 0, superior: 0, flawless: 0 },
  2: { salvaged: 55, serviceable: 35, quality: 10, superior: 0, flawless: 0 },
  3: { salvaged: 35, serviceable: 40, quality: 22, superior: 3, flawless: 0 },
  4: { salvaged: 18, serviceable: 37, quality: 33, superior: 12, flawless: 0 },
  5: { salvaged: 6, serviceable: 27, quality: 40, superior: 27, flawless: 0 },
  6: { salvaged: 0, serviceable: 15, quality: 40, superior: 45, flawless: 0 },
};

export const BASE_NODE_RADIUS: Record<ResourceNodeSubtype, number> = {
  farmland: 1.0,
  lumber_camp: 1.2,
  quarry: 1.4,
  iron_vein: 1.4,
  gold_deposit: 1.6,
};

export const TIER_TYPE_POOL: Record<
  ResourceNodeTier,
  readonly ResourceNodeSubtype[]
> = {
  1: ["farmland", "lumber_camp", "quarry", "iron_vein"],
  2: ["farmland", "lumber_camp", "quarry", "iron_vein"],
  3: ["farmland", "lumber_camp", "quarry", "iron_vein", "gold_deposit"],
  4: ["farmland", "lumber_camp", "quarry", "iron_vein", "gold_deposit"],
  5: ["farmland", "lumber_camp", "quarry", "iron_vein", "gold_deposit"],
  6: ["farmland", "lumber_camp", "quarry", "iron_vein", "gold_deposit"],
};

export const RESOURCE_NODE_MIN_SPACING = 12;
export const RESOURCE_NODE_KINGDOM_SAFE_RADIUS = KINGDOM_CLEAR_RADIUS;
export const RESOURCE_NODE_LIFESPAN_MS = 6 * 60 * 60 * 1000;

export interface ResourceDefinitionData {
  baseAmount: number;
  gatherRate: number;
  [key: string]: unknown;
}

export interface ResourceNodeData {
  resourceKey: string;
  totalAmount: number;
  remainingAmount: number;
  gatherRate: number;
  [key: string]: unknown;
}
