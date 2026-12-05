export const WILD_SKILLS = [
  "mining",
  "woodcutting",
  "foraging",
  "hunting",
  "scavenging",
] as const;
export type WildSkill = (typeof WILD_SKILLS)[number];

export const WILD_SUBTYPES = [
  "copper_rock",
  "tin_rock",
  "coal_seam",
  "fallen_timber",
  "ash_tree",
  "flax_patch",
  "game_trail",
  "abandoned_camp",
] as const;
export type WildSubtype = (typeof WILD_SUBTYPES)[number];

export const WILD_MIN_TIER = 1;
export const WILD_MAX_TIER = 3;
export type WildTier = 1 | 2 | 3;

export const WILD_GATHER_SECONDS = 15;
export const WILD_MIN_SPACING = 6;
export const WILD_LIFESPAN_MS = 30 * 60 * 1000;

export interface WildYield {
  itemKey: string;
  weight: number;
  iconKey?: string;
}

export interface WildRequirement {
  building: string;
  level: number;
  label?: string;
}

export interface WildDefinitionData {
  skill: WildSkill;
  verb: string;
  gatherSeconds: number;
  chargesMin: number;
  chargesMax: number;
  yields: WildYield[];
  requires: WildRequirement | null;
  [key: string]: unknown;
}

export interface WildNodeData {
  skill: WildSkill;
  verb: string;
  gatherSeconds: number;
  charges: number;
  remainingCharges: number;
  yields: WildYield[];
  requires: WildRequirement | null;
  [key: string]: unknown;
}

export const WILD_TIER_POOL: Record<WildTier, readonly WildSubtype[]> = {
  1: [
    "copper_rock",
    "tin_rock",
    "fallen_timber",
    "flax_patch",
    "abandoned_camp",
  ],
  2: [
    "copper_rock",
    "tin_rock",
    "coal_seam",
    "fallen_timber",
    "flax_patch",
    "game_trail",
    "abandoned_camp",
  ],
  3: ["coal_seam", "ash_tree", "game_trail", "flax_patch", "tin_rock"],
};

export const WILD_TIER_EXTRA_CHARGES: Record<WildTier, number> = {
  1: 0,
  2: 2,
  3: 4,
};

export function isWildNodeData(data: unknown): data is WildNodeData {
  if (!data || typeof data !== "object") return false;
  const candidate = data as Partial<WildNodeData>;
  return (
    typeof candidate.remainingCharges === "number" &&
    typeof candidate.gatherSeconds === "number" &&
    Array.isArray(candidate.yields)
  );
}

export function rollWildYield(
  yields: readonly WildYield[],
  random: () => number,
): string | null {
  const total = yields.reduce(
    (sum, entry) => sum + Math.max(0, entry.weight),
    0,
  );
  if (total <= 0) return null;
  let roll = random() * total;
  for (const entry of yields) {
    roll -= Math.max(0, entry.weight);
    if (roll < 0) return entry.itemKey;
  }
  return yields[yields.length - 1]?.itemKey ?? null;
}
