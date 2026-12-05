export const BATTLE_CONFIG = {
  TICK_SECONDS: 0.25,
  MELEE_RANGE: 2,
  MELEE_MOVE_SPEED_MULTIPLIER: 0.85,
  FLANK_FRONT_HALF_ARC_DEGREES: 60,
  WEDGE_MIN_MOMENTUM_STACKS: 5,
  WEDGE_COOLDOWN_SECONDS: 10,
  WEDGE_STRIKE_DAMAGE: 600,
  DEBUFF_POPUP_COOLDOWN_SECONDS: 3,
  SKILL_PROC_POPUP_COOLDOWN_SECONDS: 3,
  ATTACKS_PER_SECOND_BASE: 1,
  AGILITY_ATTACK_SPEED_PER_POINT: 0.02,
  ATTACKS_PER_SECOND_MIN: 0.25,
  ATTACKS_PER_SECOND_MAX: 4,
  MAX_ATTACKS_PER_TURN: 8,
  DAMAGE_PER_TROOP_ATTACK_POINT: 0.5,

  STRENGTH_NORMAL_DAMAGE_PER_POINT: 0.01,
  INTELLIGENCE_MAGICAL_DAMAGE_PER_POINT: 0.01,
  DEXTERITY_CRIT_CHANCE_PER_POINT: 0.0025,

  RATIO_EXPONENT: 2,
  BLOCK_DAMAGE_REDUCTION: 0.5,
  STALL_CASUALTY_FRACTION_PER_SECOND: 0.0025,
  STALL_FATIGUE_RAMP_PER_SECOND: 0.1,

  RAGE_PER_ATTACK: 50,
  RAGE_PER_HIT_TAKEN: 50,
  RAGE_PER_EXTRA_ATTACKER: 15,
  RAGE_MAX: 1000,

  DOT_DEFAULT_TICK_SECONDS: 1,
  MAX_DOT_STACKS_PER_ARMY: 64,

  MAX_BATTLE_SECONDS: 1000,
  TURN_HISTORY_LIMIT: 400,

  COUNTER_DAMAGE_MULTIPLIERS: {
    infantry: { spearmen: 1.5 },
    spearmen: { cavalry: 1.5 },
    cavalry: { infantry: 1.5, archer: 1.5, siege: 1.5 },
    archer: { infantry: 1.4, spearmen: 1.4 },
  } as Readonly<Record<string, Readonly<Record<string, number>>>>,

  BACKLINE_TYPES: ["archer", "siege"] as readonly string[],
} as const;

export const DAMAGE_VARIANCE = {
  swing: 0.15,
  skill: 0.15,
};

export type DotFlavorRule = {
  damageType: "physical" | "magical" | "true";
  tickSeconds: number;
  maxStacksPerSource: number;
  whileActive: {
    stat: "healingReceived" | "defense" | "attack" | "attackSpeed";
    percent: number;
  } | null;
};

export const DOT_FLAVORS: Record<"bleed" | "poison" | "burn", DotFlavorRule> = {
  bleed: {
    damageType: "physical",
    tickSeconds: 1,
    maxStacksPerSource: 0,
    whileActive: null,
  },
  poison: {
    damageType: "magical",
    tickSeconds: 1,
    maxStacksPerSource: 5,
    whileActive: { stat: "healingReceived", percent: -25 },
  },
  burn: {
    damageType: "magical",
    tickSeconds: 0.5,
    maxStacksPerSource: 1,
    whileActive: { stat: "defense", percent: -10 },
  },
};
