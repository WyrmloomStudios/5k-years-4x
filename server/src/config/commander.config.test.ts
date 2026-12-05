import { describe, expect, it } from "vitest";

import {
  applyCommanderXp,
  applyCommanderScaling,
  combatXpFor,
  LOSER_XP_FRACTION,
  MAX_COMMANDER_LEVEL,
  MAX_STAR_COUNT,
  starPieceCost,
  statMultiplierForLevel,
  statBonusForStars,
  STAT_BONUS_PER_STAR_PIECE,
  STAT_GROWTH_PER_LEVEL,
  XP_PER_POWER_DESTROYED,
  xpPerLevelTable,
  xpToNextLevel,
} from "./commander.config.js";

describe("xpPerLevelTable", () => {
  it("has one entry per level transition, ending at the last one", () => {
    const table = xpPerLevelTable();

    expect(table).toHaveLength(MAX_COMMANDER_LEVEL - 1);
    expect(table[0]).toBe(xpToNextLevel(1));
    expect(table.at(-1)).toBe(xpToNextLevel(MAX_COMMANDER_LEVEL - 1));
  });

  it("matches the curve the server levels commanders with", () => {
    const table = xpPerLevelTable();

    for (let level = 1; level < MAX_COMMANDER_LEVEL; level++) {
      expect(table[level - 1]).toBe(xpToNextLevel(level));
    }
  });
});

describe("applyCommanderXp", () => {
  it("banks XP below the threshold without levelling", () => {
    const needed = xpToNextLevel(1);

    expect(applyCommanderXp(1, 0, needed - 1)).toEqual({
      level: 1,
      experience: needed - 1,
    });
  });

  it("rolls over into the next level and keeps the remainder", () => {
    const needed = xpToNextLevel(1);

    expect(applyCommanderXp(1, 0, needed + 7)).toEqual({
      level: 2,
      experience: 7,
    });
  });

  it("rolls through several levels in one award", () => {
    const gain = xpToNextLevel(1) + xpToNextLevel(2) + xpToNextLevel(3);

    expect(applyCommanderXp(1, 0, gain)).toEqual({ level: 4, experience: 0 });
  });

  it("discards overflow at the cap rather than banking it", () => {
    const result = applyCommanderXp(MAX_COMMANDER_LEVEL, 0, 999_999);

    expect(result).toEqual({ level: MAX_COMMANDER_LEVEL, experience: 0 });
  });

  it("pins to the cap when a single award would overshoot it", () => {
    const result = applyCommanderXp(MAX_COMMANDER_LEVEL - 1, 0, 999_999);

    expect(result).toEqual({ level: MAX_COMMANDER_LEVEL, experience: 0 });
  });

  it("ignores negative gains", () => {
    expect(applyCommanderXp(3, 40, -100)).toEqual({ level: 3, experience: 40 });
  });
});

describe("combatXpFor", () => {
  it("scales with the power destroyed", () => {
    expect(combatXpFor(50_000, true)).toBe(50_000 * XP_PER_POWER_DESTROYED);
  });

  it("pays a reduced share on a loss", () => {
    expect(combatXpFor(50_000, false)).toBe(
      Math.floor(50_000 * XP_PER_POWER_DESTROYED * LOSER_XP_FRACTION),
    );
    expect(combatXpFor(50_000, false)).toBeLessThan(combatXpFor(50_000, true));
  });

  it("awards nothing when no power was destroyed", () => {
    expect(combatXpFor(0, true)).toBe(0);
    expect(combatXpFor(-10, true)).toBe(0);
    expect(combatXpFor(Number.NaN, true)).toBe(0);
  });
});

describe("statMultiplierForLevel", () => {
  it("leaves level 1 untouched", () => {
    expect(statMultiplierForLevel(1)).toBe(1);
  });

  it("grows proportionally per level", () => {
    expect(statMultiplierForLevel(2)).toBeCloseTo(1 + STAT_GROWTH_PER_LEVEL);
    expect(statMultiplierForLevel(MAX_COMMANDER_LEVEL)).toBeCloseTo(
      1 + STAT_GROWTH_PER_LEVEL * (MAX_COMMANDER_LEVEL - 1),
    );
  });

  it("clamps out-of-range levels instead of inverting the curve", () => {
    expect(statMultiplierForLevel(0)).toBe(1);
    expect(statMultiplierForLevel(-5)).toBe(1);
    expect(statMultiplierForLevel(MAX_COMMANDER_LEVEL + 50)).toBe(
      statMultiplierForLevel(MAX_COMMANDER_LEVEL),
    );
    expect(statMultiplierForLevel(Number.NaN)).toBe(1);
  });
});

describe("applyCommanderScaling", () => {
  it("scales only the attribute keys that are present", () => {
    const scaled = applyCommanderScaling({ agility: 10 }, 11);

    expect(scaled.agility).toBeCloseTo(10 * statMultiplierForLevel(11));
  });

  it("never touches roll chances, which are probabilities", () => {
    const scaled = applyCommanderScaling(
      {
        strength: 10,
        critChance: 0.5,
        hitChance: 1,
        critDamage: 1.5,
      } as Record<string, number>,
      MAX_COMMANDER_LEVEL,
    );

    expect(scaled.critChance).toBe(0.5);
    expect(scaled.hitChance).toBe(1);
    expect(scaled.critDamage).toBe(1.5);
    expect(scaled.strength).toBeGreaterThan(10);
  });

  it("preserves the ratios between a commander's attributes", () => {
    const base = { strength: 3, intelligence: 13 };
    const scaled = applyCommanderScaling(base, MAX_COMMANDER_LEVEL);

    expect(scaled.intelligence / scaled.strength).toBeCloseTo(13 / 3);
  });

  it("does not mutate the input", () => {
    const base = { strength: 10 };
    applyCommanderScaling(base, MAX_COMMANDER_LEVEL);

    expect(base.strength).toBe(10);
  });
});

describe("starPieceCost", () => {
  it("doubles every piece, starting at 2", () => {
    expect(starPieceCost(0)).toBe(2);
    expect(starPieceCost(1)).toBe(4);
    expect(starPieceCost(2)).toBe(8);
    expect(starPieceCost(MAX_STAR_COUNT - 1)).toBe(2 ** MAX_STAR_COUNT);
  });

  it("is null once every piece is owned", () => {
    expect(starPieceCost(MAX_STAR_COUNT)).toBeNull();
    expect(starPieceCost(MAX_STAR_COUNT + 3)).toBeNull();
  });
});

describe("applyCommanderScaling with stars", () => {
  it("adds the star bonus to the base, then scales by level", () => {
    const scaled = applyCommanderScaling({ strength: 10 }, 11, 6);

    expect(scaled.strength).toBeCloseTo(
      (10 + statBonusForStars(6)) * statMultiplierForLevel(11),
    );
  });

  it("gives every scaled stat the same flat bonus", () => {
    const scaled = applyCommanderScaling({ strength: 3, siege: 13 }, 1, 2);

    expect(scaled.strength).toBe(3 + 2 * STAT_BONUS_PER_STAR_PIECE);
    expect(scaled.siege).toBe(13 + 2 * STAT_BONUS_PER_STAR_PIECE);
  });

  it("leaves roll chances alone", () => {
    const scaled = applyCommanderScaling(
      { critChance: 0.5 } as Record<string, number>,
      1,
      MAX_STAR_COUNT,
    );
    expect(scaled.critChance).toBe(0.5);
  });

  it("no stars is plain level scaling", () => {
    expect(applyCommanderScaling({ strength: 10 }, 11).strength).toBeCloseTo(
      10 * statMultiplierForLevel(11),
    );
    expect(statBonusForStars(0)).toBe(0);
  });

  it("clamps out-of-range star counts", () => {
    expect(statBonusForStars(-2)).toBe(0);
    expect(statBonusForStars(MAX_STAR_COUNT + 10)).toBe(
      statBonusForStars(MAX_STAR_COUNT),
    );
  });
});
