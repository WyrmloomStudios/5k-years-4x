import { describe, expect, it } from "vitest";
import { equippedFixture } from "../test/skill-fixtures.js";
import { STATIC_SKILLS } from "../db/seeds/skill-seed.seed.js";
import type { EquippedSkill } from "./skill-effect.js";
import {
  addConversion,
  addModifier,
  healthFraction,
  pruneExpiredModifiers,
  readyActiveSkill,
  resolveAmount,
  statMultiplier,
  standingBonuses,
  statPercent,
  type SkillBearer,
} from "./battle-skills.js";

function makeBearer(overrides: {
  skills?: EquippedSkill[];
  healthyCount?: number;
  startingHealthyCount?: number;
  rage?: number;
}): SkillBearer {
  const healthyCount = overrides.healthyCount ?? 1000;
  return {
    skills: overrides.skills ?? [],
    modifiers: [],
    rage: overrides.rage ?? 0,
    troopGroups: [
      {
        healthyCount,
        startingHealthyCount: overrides.startingHealthyCount ?? 1000,
      },
    ],
  };
}

describe("healthFraction", () => {
  it("measures what is left against what the army brought", () => {
    const bearer = makeBearer({
      healthyCount: 250,
      startingHealthyCount: 1000,
    });
    expect(healthFraction(bearer)).toBe(0.25);
  });

  it("reads a wiped army as zero rather than dividing by nothing", () => {
    const bearer = makeBearer({ healthyCount: 0, startingHealthyCount: 0 });
    expect(healthFraction(bearer)).toBe(0);
  });
});

describe("Crown of Thorns", () => {
  const now = 1_000;

  it("does nothing while the army is above the health threshold", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns")],
      healthyCount: 600,
    });
    expect(statMultiplier(bearer, "damageTaken", now)).toBe(1);
    expect(statMultiplier(bearer, "healingReceived", now)).toBe(1);
  });

  it("cuts damage taken and lifts healing once below half health", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns")],
      healthyCount: 499,
    });
    expect(statPercent(bearer, "damageTaken", now)).toBe(-10);
    expect(statMultiplier(bearer, "damageTaken", now)).toBeCloseTo(0.9);
    expect(statMultiplier(bearer, "healingReceived", now)).toBeCloseTo(1.1);
  });

  it("scales with the trained level", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns", { level: 5 })],
      healthyCount: 100,
    });
    expect(statMultiplier(bearer, "damageTaken", now)).toBeCloseTo(0.78);
    expect(statMultiplier(bearer, "healingReceived", now)).toBeCloseTo(1.22);
  });

  it("switches itself back off when healing lifts the army over the line", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns")],
      healthyCount: 400,
    });
    expect(statMultiplier(bearer, "damageTaken", now)).toBeCloseTo(0.9);

    bearer.troopGroups[0]!.healthyCount = 700;
    expect(statMultiplier(bearer, "damageTaken", now)).toBe(1);
  });
});

describe("standing passives vs cast effects", () => {
  const now = 1_000;

  it("leaves an active's buffs out until it actually casts", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("The Leper King's Defiance")],
    });
    expect(statMultiplier(bearer, "defense", now)).toBe(1);
  });

  it("ignores passives gated on an event trigger it cannot see", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Champion's Riposte")],
    });
    expect(statPercent(bearer, "evasionChance", now)).toBe(0);
  });

  it("applies an ungated passive at all times", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Spacing Advantage", { level: 5 })],
    });
    expect(statPercent(bearer, "evasionChance", now)).toBe(15);
  });
});

describe("timed modifiers", () => {
  it("stops counting the moment it expires", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", 20, 3, "skill_a", 1_000);

    expect(statMultiplier(bearer, "defense", 2_000)).toBeCloseTo(1.2);
    expect(statMultiplier(bearer, "defense", 4_000)).toBe(1);
  });

  it("refreshes rather than stacks when the same skill recasts", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", 20, 3, "skill_a", 1_000);
    addModifier(bearer, "defense", 20, 3, "skill_a", 2_000);

    expect(bearer.modifiers).toHaveLength(1);
    expect(statPercent(bearer, "defense", 2_000)).toBe(20);
    expect(bearer.modifiers[0]!.expiresAt).toBe(5_000);
  });

  it("remembers the level of whoever applied it last", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", 20, 3, "skill_a", 1_000, { skillLevel: 1 });
    addModifier(bearer, "defense", 40, 3, "skill_a", 2_000, { skillLevel: 5 });

    expect(bearer.modifiers[0]!.skillLevel).toBe(5);
  });

  it("stacks across different skills", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", 20, 3, "skill_a", 1_000);
    addModifier(bearer, "defense", 10, 3, "skill_b", 1_000);
    expect(statPercent(bearer, "defense", 2_000)).toBe(30);
  });

  it("adds onto a standing passive on the same stat", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns")],
      healthyCount: 100,
    });
    addModifier(bearer, "damageTaken", -15, 3, "skill_a", 1_000);
    expect(statPercent(bearer, "damageTaken", 2_000)).toBe(-25);
  });

  it("floors a stat at zero instead of inverting it", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", -160, 3, "skill_a", 1_000);
    expect(statMultiplier(bearer, "defense", 2_000)).toBe(0);
  });

  it("drops expired entries when pruned", () => {
    const bearer = makeBearer({});
    addModifier(bearer, "defense", 20, 3, "skill_a", 1_000);
    pruneExpiredModifiers(bearer, 5_000);
    expect(bearer.modifiers).toHaveLength(0);
  });
});

describe("readyActiveSkill", () => {
  it("holds until rage covers the requirement", () => {
    const defiance = equippedFixture("The Leper King's Defiance");
    const bearer = makeBearer({ skills: [defiance], rage: 999 });
    expect(readyActiveSkill(bearer)).toBeNull();

    bearer.rage = 1000;
    expect(readyActiveSkill(bearer)).toBe(defiance);
  });

  it("never picks a passive", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Crown of Thorns")],
      rage: 1000,
    });
    expect(readyActiveSkill(bearer)).toBeNull();
  });
});

describe("attribute scaling", () => {
  it("folds the commander's attributes into a skill's curve", () => {
    const defiance = equippedFixture("The Leper King's Defiance");
    const damage = defiance.effects.find((effect) => effect.kind === "damage")!;
    const heal = defiance.effects.find((effect) => effect.kind === "heal")!;

    expect(resolveAmount(defiance, damage.amount)).toBeCloseTo(608.25);
    expect(resolveAmount(defiance, heal.amount)).toBeCloseTo(509.2);
  });
});

describe("seeded skill catalog", () => {
  it("gives every active skill a rage cost, or it could never be cast", () => {
    const uncastable = STATIC_SKILLS.filter(
      (skill) => skill.type === "active" && !(skill.rageRequirement! > 0),
    ).map((skill) => skill.name);
    expect(uncastable).toEqual([]);
  });

  it("keeps Piercing Bolt's hit in the range of the other actives", () => {
    const bolt = equippedFixture("Piercing Bolt");
    expect(resolveAmount(bolt, bolt.effects[0]!.amount)).toBeGreaterThan(400);
  });
});

describe("stat_convert", () => {
  const now = 1_000;

  it("Precision Calibration turns attack speed bonus into crit damage", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Precision Calibration")],
    });
    bearer.attacksPerSecond = 2;
    expect(statPercent(bearer, "critDamage", now)).toBeCloseTo(10);

    addModifier(bearer, "attackSpeed", 50, 60, "haste", now);
    expect(statPercent(bearer, "critDamage", now)).toBeCloseTo(15);
  });

  it("Deadeye Focus spends attack speed for crit damage", () => {
    const bearer = makeBearer({ skills: [equippedFixture("Deadeye Focus")] });
    bearer.attacksPerSecond = 2;

    expect(statPercent(bearer, "attackSpeed", now)).toBeCloseTo(-10);
    expect(statPercent(bearer, "critDamage", now)).toBeCloseTo(4.5);
  });

  it("converts nothing from a stat with no bonus", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Precision Calibration")],
    });
    bearer.attacksPerSecond = 1;
    expect(statPercent(bearer, "critDamage", now)).toBeCloseTo(0);
  });
});

describe("Hammer's Momentum", () => {
  const now = 1_000;

  it("grants each stat per stack and nothing at zero stacks", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Hammer's Momentum")],
    });
    expect(statPercent(bearer, "cavalryAttack", now)).toBe(0);

    bearer.momentumStacks = 10;
    expect(statPercent(bearer, "cavalryAttack", now)).toBeCloseTo(30);
    expect(statPercent(bearer, "marchSpeed", now)).toBeCloseTo(20);
    expect(statPercent(bearer, "skillDamage", now)).toBe(0);
  });

  it("turns march speed into charge damage on top of the stacks", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Hammer's Momentum")],
    });
    bearer.momentumStacks = 10;
    bearer.paceBonusPercent = 20;
    expect(statPercent(bearer, "chargeDamage", now)).toBeCloseTo(80);

    bearer.paceBonusPercent = 50;
    expect(statPercent(bearer, "chargeDamage", now)).toBeCloseTo(155);
  });

  it("is not a standing bonus baked into the sent march speed", () => {
    const bearer = makeBearer({
      skills: [equippedFixture("Hammer's Momentum")],
    });
    expect(standingBonuses(bearer)).toEqual([]);
  });
});

describe("timed stat_convert", () => {
  const now = 1_000;

  it("turns the live pace bonus into skill damage until it expires", () => {
    const bearer = makeBearer({});
    bearer.paceBonusPercent = 30;
    addConversion(bearer, {
      stat: "skillDamage",
      fromStat: "marchSpeed",
      share: 2.5,
      expiresAt: now + 3_000,
      skillId: "charge",
    });
    expect(statPercent(bearer, "skillDamage", now)).toBeCloseTo(75);

    bearer.paceBonusPercent = -15;
    expect(statPercent(bearer, "skillDamage", now)).toBeCloseTo(0);

    bearer.paceBonusPercent = 30;
    expect(statPercent(bearer, "skillDamage", now + 3_000)).toBeCloseTo(0);
    pruneExpiredModifiers(bearer, now + 3_000);
    expect(bearer.conversions).toEqual([]);
  });
});
