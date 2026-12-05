import type { rarityEnum } from "../db/schema.js";

type Rarity = (typeof rarityEnum.enumValues)[number];

export const MAX_COMMANDER_LEVEL = 60;

export const MAX_COMMANDER_STARS = 5;
export const PIECES_PER_STAR = 3;
export const MAX_STAR_COUNT = MAX_COMMANDER_STARS * PIECES_PER_STAR;

export const UNLOCK_MEDAL_COST: Record<Rarity, number> = {
  common: 10,
  uncommon: 20,
  rare: 30,
  epic: 40,
  legendary: 60,
};

export const STAT_BONUS_PER_STAR_PIECE = 1;

export function starPieceCost(starCount: number): number | null {
  const owned = clampStarCount(starCount);
  if (owned >= MAX_STAR_COUNT) return null;
  return 2 ** (owned + 1);
}

export const MAX_CUSTOM_SKILL_SLOTS = 2;

export const STAT_GROWTH_PER_LEVEL = 0.05;

export const SCALED_ATTRIBUTES = [
  "strength",
  "dexterity",
  "agility",
  "intelligence",
  "siege",
  "leadership",
] as const;

export type ScaledAttribute = (typeof SCALED_ATTRIBUTES)[number];

export interface CommanderConfigDto {
  maxLevel: number;
  maxStars: number;
  piecesPerStar: number;
  maxStarCount: number;
  maxCustomSkillSlots: number;
  statGrowthPerLevel: number;
  statBonusPerStarPiece: number;
  starPieceCosts: number[];
  xpPerLevel: number[];
  talentPointsPerLevel: number;
  talentPointsPerStar: number;
  maxTalentPoints: number;
}

export function buildCommanderConfig(): CommanderConfigDto {
  return {
    maxLevel: MAX_COMMANDER_LEVEL,
    maxStars: MAX_COMMANDER_STARS,
    piecesPerStar: PIECES_PER_STAR,
    maxStarCount: MAX_STAR_COUNT,
    maxCustomSkillSlots: MAX_CUSTOM_SKILL_SLOTS,
    statGrowthPerLevel: STAT_GROWTH_PER_LEVEL,
    statBonusPerStarPiece: STAT_BONUS_PER_STAR_PIECE,
    starPieceCosts: Array.from(
      { length: MAX_STAR_COUNT },
      (_, owned) => starPieceCost(owned)!,
    ),
    xpPerLevel: xpPerLevelTable(),
    talentPointsPerLevel: TALENT_POINTS_PER_LEVEL,
    talentPointsPerStar: TALENT_POINTS_PER_STAR,
    maxTalentPoints: MAX_TALENT_POINTS,
  };
}

export function xpPerLevelTable(): number[] {
  const table: number[] = [];
  for (let level = 1; level < MAX_COMMANDER_LEVEL; level++) {
    table.push(xpToNextLevel(level));
  }
  return table;
}

export function statMultiplierForLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  const clamped = Math.min(Math.max(1, Math.trunc(level)), MAX_COMMANDER_LEVEL);
  return 1 + STAT_GROWTH_PER_LEVEL * (clamped - 1);
}

export function statBonusForStars(starCount: number): number {
  return STAT_BONUS_PER_STAR_PIECE * clampStarCount(starCount);
}

export function applyCommanderScaling<
  T extends Partial<Record<ScaledAttribute, number>>,
>(stats: T, level: number, starCount = 0): T {
  const bonus = statBonusForStars(starCount);
  const multiplier = statMultiplierForLevel(level);
  const scaled: Record<string, unknown> = { ...stats };

  for (const attribute of SCALED_ATTRIBUTES) {
    const value = scaled[attribute];
    if (typeof value === "number") {
      scaled[attribute] = (value + bonus) * multiplier;
    }
  }

  return scaled as T;
}

export function clampStarCount(starCount: number): number {
  if (!Number.isFinite(starCount)) return 0;
  return Math.min(Math.max(0, Math.trunc(starCount)), MAX_STAR_COUNT);
}

export const TALENT_POINTS_PER_LEVEL = 1;
export const TALENT_POINTS_PER_STAR = 2;

export function talentPointsFor(level: number, starCount: number): number {
  const clampedLevel = Math.min(
    Math.max(1, Math.trunc(level)),
    MAX_COMMANDER_LEVEL,
  );
  const fullStars = Math.trunc(clampStarCount(starCount) / PIECES_PER_STAR);

  return (
    (clampedLevel - 1) * TALENT_POINTS_PER_LEVEL +
    fullStars * TALENT_POINTS_PER_STAR
  );
}

export const MAX_TALENT_POINTS = talentPointsFor(
  MAX_COMMANDER_LEVEL,
  MAX_STAR_COUNT,
);

export function xpToNextLevel(level: number): number {
  return 100 + (level - 1) * 50;
}

export interface CommanderProgress {
  level: number;
  experience: number;
}

export function applyCommanderXp(
  level: number,
  experience: number,
  gain: number,
): CommanderProgress {
  let newLevel = level;
  let newExp = experience + Math.max(0, gain);

  while (newLevel < MAX_COMMANDER_LEVEL) {
    const needed = xpToNextLevel(newLevel);
    if (newExp < needed) break;
    newExp -= needed;
    newLevel++;
  }

  if (newLevel >= MAX_COMMANDER_LEVEL) {
    return { level: MAX_COMMANDER_LEVEL, experience: 0 };
  }

  return { level: newLevel, experience: newExp };
}

export const XP_PER_POWER_DESTROYED = 0.01;
export const LOSER_XP_FRACTION = 0.25;
export const LIEUTENANT_XP_FRACTION = 0.5;

export function combatXpFor(powerDestroyed: number, won: boolean): number {
  if (!Number.isFinite(powerDestroyed) || powerDestroyed <= 0) return 0;

  const earned = powerDestroyed * XP_PER_POWER_DESTROYED;
  return Math.floor(won ? earned : earned * LOSER_XP_FRACTION);
}
