import type { MaterialGrade } from "./resource-node.config.js";
import type { GradedLineKey } from "./material.config.js";
import type { BuildingRequirement } from "./production.config.js";

export type RecipeCategory = "refining" | "gear" | "ammunition";

export type RecipeIngredient =
  | { itemKey: string; quantity: number }
  | { line: GradedLineKey; minGrade: MaterialGrade; quantity: number };

export interface Recipe {
  key: string;
  category: RecipeCategory;
  seconds: number;
  requires?: BuildingRequirement;
  outputKey?: string;
  outputLine?: GradedLineKey;
  outputQuantity: number;
  inputs: readonly RecipeIngredient[];
}

export const MAX_CRAFT_TIMES = 999;

export function isLineIngredient(ingredient: RecipeIngredient): ingredient is {
  line: GradedLineKey;
  minGrade: MaterialGrade;
  quantity: number;
} {
  return "line" in ingredient;
}

const item = (itemKey: string, quantity: number): RecipeIngredient => ({
  itemKey,
  quantity,
});
const graded = (
  line: GradedLineKey,
  minGrade: MaterialGrade,
  quantity: number,
): RecipeIngredient => ({ line, minGrade, quantity });

export const RECIPES: readonly Recipe[] = [
  {
    key: "carve_arrow_shafts",
    category: "refining",
    seconds: 5,
    requires: { lumber_mill: 1 },
    outputKey: "arrow_shafts",
    outputQuantity: 5,
    inputs: [item("rough_logs", 1)],
  },
  {
    key: "shape_bow_stave",
    category: "refining",
    seconds: 30,
    requires: { lumber_mill: 3 },
    outputKey: "bow_stave",
    outputQuantity: 1,
    inputs: [item("ash_logs", 2)],
  },
  {
    key: "arrow_fletching",
    category: "refining",
    seconds: 10,
    requires: { lumber_mill: 1 },
    outputKey: "arrow_fletching",
    outputQuantity: 2,
    inputs: [item("flax", 1)],
  },
  {
    key: "spin_bowstring",
    category: "refining",
    seconds: 20,
    requires: { farm: 1 },
    outputKey: "bowstring",
    outputQuantity: 1,
    inputs: [item("flax", 3)],
  },
  {
    key: "weave_linen_bolt",
    category: "refining",
    seconds: 45,
    requires: { farm: 1 },
    outputKey: "linen_bolt",
    outputQuantity: 1,
    inputs: [item("scrap_linen", 4)],
  },
  {
    key: "cut_leather_strips",
    category: "refining",
    seconds: 10,
    requires: { farm: 1 },
    outputKey: "leather_strips",
    outputQuantity: 3,
    inputs: [item("scrap_leather", 1)],
  },
  {
    key: "tan_leather",
    category: "refining",
    seconds: 60,
    requires: { farm: 2 },
    outputLine: "leather",
    outputQuantity: 1,
    inputs: [graded("hide", "salvaged", 2)],
  },
  {
    key: "smelt_bronze",
    category: "refining",
    seconds: 30,
    requires: { mine: 2 },
    outputKey: "rough_bronze_bar",
    outputQuantity: 1,
    inputs: [
      item("rough_copper_ore", 1),
      item("rough_tin_ore", 1),
      item("coal", 1),
    ],
  },
  {
    key: "smelt_iron",
    category: "refining",
    seconds: 45,
    requires: { mine: 3 },
    outputLine: "iron_bar",
    outputQuantity: 1,
    inputs: [graded("iron_ore", "salvaged", 2), item("coal", 1)],
  },
  {
    key: "bronze_arrowhead",
    category: "refining",
    seconds: 30,
    requires: { mine: 2 },
    outputKey: "arrowhead_bronze",
    outputQuantity: 15,
    inputs: [item("rough_bronze_bar", 1)],
  },
  {
    key: "iron_arrowhead",
    category: "refining",
    seconds: 40,
    requires: { mine: 3 },
    outputKey: "arrowhead_iron",
    outputQuantity: 15,
    inputs: [graded("iron_bar", "salvaged", 1)],
  },
  {
    key: "forge_iron_longsword",
    category: "gear",
    seconds: 900,
    requires: { smithy: 1 },
    outputKey: "iron_longsword",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "salvaged", 3), item("leather_strips", 1)],
  },
  {
    key: "string_ranger_bow",
    category: "gear",
    seconds: 900,
    requires: { smithy: 1 },
    outputKey: "ranger_bow",
    outputQuantity: 1,
    inputs: [
      item("bow_stave", 1),
      item("bowstring", 1),
      item("leather_strips", 1),
    ],
  },
  {
    key: "forge_war_pike",
    category: "gear",
    seconds: 900,
    requires: { smithy: 1 },
    outputKey: "war_pike",
    outputQuantity: 1,
    inputs: [item("rough_logs", 2), graded("iron_bar", "salvaged", 2)],
  },
  {
    key: "sew_padded_gambeson",
    category: "gear",
    seconds: 600,
    requires: { smithy: 1 },
    outputKey: "padded_gambeson",
    outputQuantity: 1,
    inputs: [item("scrap_cloth", 4), item("linen_bolt", 2)],
  },
  {
    key: "stitch_ranger_leathers",
    category: "gear",
    seconds: 1200,
    requires: { smithy: 2 },
    outputKey: "ranger_leathers",
    outputQuantity: 1,
    inputs: [graded("leather", "salvaged", 3), item("leather_strips", 4)],
  },
  {
    key: "forge_iron_helm",
    category: "gear",
    seconds: 900,
    requires: { smithy: 1 },
    outputKey: "iron_helm",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "salvaged", 3), item("scrap_cloth", 1)],
  },
  {
    key: "forge_horned_helm",
    category: "gear",
    seconds: 1500,
    requires: { smithy: 2 },
    outputKey: "horned_helm",
    outputQuantity: 1,
    inputs: [
      graded("iron_bar", "salvaged", 3),
      item("rough_bronze_bar", 2),
      item("scrap_leather", 2),
    ],
  },
  {
    key: "stitch_marching_boots",
    category: "gear",
    seconds: 600,
    requires: { smithy: 1 },
    outputKey: "marching_boots",
    outputQuantity: 1,
    inputs: [graded("leather", "salvaged", 2), item("leather_strips", 2)],
  },
  {
    key: "forge_iron_greaves",
    category: "gear",
    seconds: 1200,
    requires: { smithy: 2 },
    outputKey: "iron_greaves",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "salvaged", 4), item("leather_strips", 2)],
  },
  {
    key: "cast_signet_ring",
    category: "gear",
    seconds: 900,
    requires: { smithy: 1 },
    outputKey: "signet_ring",
    outputQuantity: 1,
    inputs: [item("rough_bronze_bar", 2)],
  },
  {
    key: "sew_militia_pennant",
    category: "gear",
    seconds: 600,
    requires: { smithy: 1 },
    outputKey: "militia_pennant",
    outputQuantity: 1,
    inputs: [item("rough_logs", 1), item("linen_bolt", 2)],
  },
  {
    key: "forge_fine_iron_longsword",
    category: "gear",
    seconds: 1800,
    requires: { smithy: 3 },
    outputKey: "fine_iron_longsword",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "quality", 3), item("leather_strips", 2)],
  },
  {
    key: "forge_fine_iron_helm",
    category: "gear",
    seconds: 1800,
    requires: { smithy: 3 },
    outputKey: "fine_iron_helm",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "quality", 3), item("linen_bolt", 1)],
  },
  {
    key: "forge_fine_iron_greaves",
    category: "gear",
    seconds: 2400,
    requires: { smithy: 3 },
    outputKey: "fine_iron_greaves",
    outputQuantity: 1,
    inputs: [graded("iron_bar", "quality", 4), item("leather_strips", 2)],
  },
  {
    key: "stitch_fine_ranger_leathers",
    category: "gear",
    seconds: 2400,
    requires: { smithy: 3 },
    outputKey: "fine_ranger_leathers",
    outputQuantity: 1,
    inputs: [graded("leather", "quality", 3), item("leather_strips", 4)],
  },
  {
    key: "stitch_fine_marching_boots",
    category: "gear",
    seconds: 1200,
    requires: { smithy: 3 },
    outputKey: "fine_marching_boots",
    outputQuantity: 1,
    inputs: [graded("leather", "quality", 2), item("leather_strips", 2)],
  },
  {
    key: "bronze_arrow",
    category: "ammunition",
    seconds: 3,
    requires: { smithy: 1 },
    outputKey: "arrow_bronze",
    outputQuantity: 1,
    inputs: [
      item("arrow_shafts", 1),
      item("arrowhead_bronze", 1),
      item("arrow_fletching", 1),
    ],
  },
  {
    key: "iron_arrow",
    category: "ammunition",
    seconds: 4,
    requires: { smithy: 2 },
    outputKey: "arrow_iron",
    outputQuantity: 1,
    inputs: [
      item("arrow_shafts", 1),
      item("arrowhead_iron", 1),
      item("arrow_fletching", 1),
    ],
  },
  {
    key: "bronze_crossbow_bolt",
    category: "ammunition",
    seconds: 3,
    requires: { smithy: 1 },
    outputKey: "crossbow_bolt_bronze",
    outputQuantity: 1,
    inputs: [item("arrow_shafts", 1), item("arrowhead_bronze", 1)],
  },
  {
    key: "cast_iron_cannonballs",
    category: "ammunition",
    seconds: 20,
    requires: { smithy: 3 },
    outputKey: "iron_cannonball",
    outputQuantity: 5,
    inputs: [graded("iron_bar", "salvaged", 2), item("coal", 1)],
  },
  {
    key: "ballista_bolt",
    category: "ammunition",
    seconds: 30,
    requires: { smithy: 3 },
    outputKey: "ballista_bolt",
    outputQuantity: 1,
    inputs: [
      item("rough_logs", 2),
      graded("iron_bar", "salvaged", 1),
      item("feathers", 2),
    ],
  },
];

export function recipeByKey(key: string): Recipe | undefined {
  return RECIPES.find((recipe) => recipe.key === key);
}
