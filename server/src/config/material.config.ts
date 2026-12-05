import type { rarityEnum } from "../db/schema.js";
import {
  MATERIAL_GRADES,
  MAX_GATHERED_GRADE,
  TIER_GRADE_WEIGHTS,
  type MaterialGrade,
  type ResourceNodeSubtype,
  type ResourceNodeTier,
} from "./resource-node.config.js";

type Rarity = (typeof rarityEnum.enumValues)[number];

export interface MaterialLine {
  key: string;
  name: string;
  description: string;
}

export const MATERIAL_LINES = {
  farmland: {
    key: "hide",
    name: "Hide",
    description: "Cured animal hide from the farmlands, worked into leather.",
  },
  lumber_camp: {
    key: "hardwood",
    name: "Hardwood",
    description: "Dense, seasoned timber from the deep woods.",
  },
  quarry: {
    key: "marble",
    name: "Marble",
    description: "Fine stone cut from the quarry's heart.",
  },
  iron_vein: {
    key: "iron_ore",
    name: "Iron Ore",
    description: "Raw ore, rich enough to smelt.",
  },
  gold_deposit: {
    key: "gold_dust",
    name: "Gold Dust",
    description: "Panned gold, the stuff of fine inlay.",
  },
} as const satisfies Record<ResourceNodeSubtype, MaterialLine>;

export type MaterialLineKey =
  (typeof MATERIAL_LINES)[ResourceNodeSubtype]["key"];

export interface RefinedLine extends MaterialLine {
  valueMultiplier: number;
}

export const REFINED_LINES = {
  iron_bar: {
    key: "iron_bar",
    name: "Iron Bar",
    description:
      "Iron smelted with coal. The better the ore, the truer the bar.",
    valueMultiplier: 2,
  },
  leather: {
    key: "leather",
    name: "Leather",
    description: "A whole cured hide, supple and tough.",
    valueMultiplier: 1.5,
  },
} as const satisfies Record<string, RefinedLine>;

export type RefinedLineKey = keyof typeof REFINED_LINES;
export type GradedLineKey = MaterialLineKey | RefinedLineKey;

export const GRADED_LINES: Record<GradedLineKey, MaterialLine> = {
  ...(Object.fromEntries(
    Object.values(MATERIAL_LINES).map((line) => [line.key, line]),
  ) as Record<MaterialLineKey, MaterialLine>),
  ...REFINED_LINES,
};

export function isGradedLineKey(value: string): value is GradedLineKey {
  return value in GRADED_LINES;
}

export function gradedItemKey(
  line: GradedLineKey,
  grade: MaterialGrade,
): string {
  return `${line}_${grade}`;
}

export function gradeRank(grade: MaterialGrade): number {
  return MATERIAL_GRADES.indexOf(grade);
}

export function gradesAtLeast(minimum: MaterialGrade): MaterialGrade[] {
  return MATERIAL_GRADES.filter(
    (grade) => gradeRank(grade) >= gradeRank(minimum),
  );
}

export function lowestGrade(grades: readonly MaterialGrade[]): MaterialGrade {
  let lowest = grades[0] ?? MATERIAL_GRADES[0];
  for (const grade of grades)
    if (gradeRank(grade) < gradeRank(lowest)) lowest = grade;
  return lowest;
}

export const GRADE_LABEL: Record<MaterialGrade, string> = {
  salvaged: "Salvaged",
  serviceable: "Serviceable",
  quality: "Quality",
  superior: "Superior",
  flawless: "Flawless",
};

export const GRADE_RARITY: Record<MaterialGrade, Rarity> = {
  salvaged: "common",
  serviceable: "uncommon",
  quality: "rare",
  superior: "epic",
  flawless: "legendary",
};

export const GRADE_VALUE: Record<MaterialGrade, number> = {
  salvaged: 10,
  serviceable: 30,
  quality: 90,
  superior: 270,
  flawless: 810,
};

export const MATERIAL_ROLL_EVERY = 2_500;

export function materialItemKey(
  subtype: ResourceNodeSubtype,
  grade: MaterialGrade,
): string {
  return `${MATERIAL_LINES[subtype].key}_${grade}`;
}

export function materialRolls(cargoBefore: number, cargoAfter: number): number {
  return Math.max(
    0,
    Math.floor(cargoAfter / MATERIAL_ROLL_EVERY) -
      Math.floor(cargoBefore / MATERIAL_ROLL_EVERY),
  );
}

export function rollMaterialGrade(
  tier: ResourceNodeTier,
  upgradeChancePercent: number,
  random: () => number,
): MaterialGrade {
  const weights = TIER_GRADE_WEIGHTS[tier];
  const total = MATERIAL_GRADES.reduce((sum, grade) => sum + weights[grade], 0);
  let roll = random() * total;
  let gradeIndex = 0;
  for (let index = 0; index < MATERIAL_GRADES.length; index++) {
    roll -= weights[MATERIAL_GRADES[index]!];
    if (roll < 0) {
      gradeIndex = index;
      break;
    }
  }
  const cap = MATERIAL_GRADES.indexOf(MAX_GATHERED_GRADE);
  if (gradeIndex < cap && random() * 100 < upgradeChancePercent) {
    gradeIndex += 1;
  }
  return MATERIAL_GRADES[Math.min(gradeIndex, cap)]!;
}

export function rollMaterials(
  subtype: ResourceNodeSubtype,
  tier: ResourceNodeTier,
  rolls: number,
  upgradeChancePercent: number,
  random: () => number,
): Record<string, number> {
  const drops: Record<string, number> = {};
  for (let index = 0; index < rolls; index++) {
    const key = materialItemKey(
      subtype,
      rollMaterialGrade(tier, upgradeChancePercent, random),
    );
    drops[key] = (drops[key] ?? 0) + 1;
  }
  return drops;
}

export function mergeMaterials(
  base: Record<string, number>,
  extra: Record<string, number>,
): Record<string, number> {
  const merged = { ...base };
  for (const [key, quantity] of Object.entries(extra)) {
    merged[key] = (merged[key] ?? 0) + quantity;
  }
  return merged;
}
