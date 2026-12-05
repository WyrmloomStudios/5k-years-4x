import type {
  BuffableStat,
  ControlStatus,
  DamageOverTime,
  EffectKind,
  EffectScope,
  EffectStatus,
  EffectTrigger,
  HealPriority,
  MarchTarget,
  SkillAttribute,
  SkillDamageType,
  SkillEffect,
  ValueFormula,
} from "../schema.js";

const NULL_EFFECT: Omit<SkillEffect, "kind"> = {
  amount: null,
  stat: null,
  fromStat: null,
  fromAmount: null,
  status: null,
  scope: null,
  chance: null,
  tick: null,
  duration: null,
  healthThreshold: null,
  healPriority: null,
  triggers: [],
  requiresStatuses: [],
  requiresTargets: [],
  targets: null,
  damageType: null,
};

function effect(kind: EffectKind, fields: Partial<SkillEffect>): SkillEffect {
  return { ...NULL_EFFECT, kind, ...fields };
}

type OneOrMany<T> = T | readonly T[];

function toList<T>(value: OneOrMany<T> | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...(value as readonly T[])] : [value as T];
}

export function table(...values: number[]): ValueFormula {
  return { curve: { type: "table", values } };
}

export function linear(base: number, step = 0): ValueFormula {
  return { curve: { type: "linear", base, step } };
}

export function geometric(base: number, factor: number): ValueFormula {
  return { curve: { type: "geometric", base, factor } };
}

export function attrs(
  formula: ValueFormula,
  coefficients: Partial<Record<SkillAttribute, number>>,
): ValueFormula {
  return {
    ...formula,
    attributes: Object.entries(coefficients).map(
      ([attribute, coefficient]) => ({
        attribute: attribute as SkillAttribute,
        coefficient,
      }),
    ),
  };
}

export const damage = (
  amount: ValueFormula,
  options: {
    targets?: ValueFormula;
    triggers?: OneOrMany<EffectTrigger>;
    requiresStatuses?: OneOrMany<EffectStatus>;
    damageType?: SkillDamageType;
    requiresFlank?: boolean;
  } = {},
): SkillEffect =>
  effect("damage", {
    amount,
    targets: options.targets ?? null,
    triggers: toList(options.triggers),
    requiresStatuses: toList(options.requiresStatuses),
    damageType: options.damageType ?? "physical",
    ...(options.requiresFlank ? { requiresFlank: true } : {}),
  });

export const heal = (
  amount: ValueFormula,
  options: {
    tick?: ValueFormula;
    triggers?: OneOrMany<EffectTrigger>;
    healPriority?: HealPriority;
  } = {},
): SkillEffect =>
  effect("heal", {
    amount,
    tick: options.tick ?? null,
    triggers: toList(options.triggers),
    healPriority: options.healPriority ?? null,
  });

export const cleanse = (
  amount: ValueFormula,
  options: {
    only?: EffectStatus;
    from?: EffectScope;
    tick?: ValueFormula;
    triggers?: OneOrMany<EffectTrigger>;
  } = {},
): SkillEffect =>
  effect("cleanse", {
    amount,
    status: options.only ?? null,
    scope: options.from ?? "any",
    tick: options.tick ?? null,
    triggers: toList(options.triggers),
  });

export const shield = (amount: ValueFormula): SkillEffect =>
  effect("shield", { amount });

export const leech = (
  amount: ValueFormula,
  options: {
    triggers?: OneOrMany<EffectTrigger>;
    requiresStatuses?: OneOrMany<EffectStatus>;
    healPriority?: HealPriority;
  } = {},
): SkillEffect =>
  effect("leech", {
    amount,
    triggers: toList(options.triggers),
    requiresStatuses: toList(options.requiresStatuses),
    healPriority: options.healPriority ?? "self",
  });

export const range = (
  amount: ValueFormula,
  options: { targets?: ValueFormula } = {},
): SkillEffect => effect("range", { amount, targets: options.targets ?? null });

export const rage = (
  amount: ValueFormula,
  triggers: OneOrMany<EffectTrigger> = [],
): SkillEffect => effect("rage", { amount, triggers: toList(triggers) });

export const rageDrain = (
  amount: ValueFormula,
  options: {
    requiresFlank?: boolean;
    triggers?: OneOrMany<EffectTrigger>;
  } = {},
): SkillEffect =>
  effect("rage_drain", {
    amount,
    triggers: toList(options.triggers),
    ...(options.requiresFlank ? { requiresFlank: true } : {}),
  });

export const momentum = (
  maxStacks: ValueFormula,
  secondsPerStack: ValueFormula,
): SkillEffect =>
  effect("momentum", { amount: maxStacks, tick: secondsPerStack });

type StatChangeOptions = {
  duration?: ValueFormula;
  tick?: ValueFormula;
  healthThreshold?: ValueFormula;
  triggers?: OneOrMany<EffectTrigger>;
  requiresStatuses?: OneOrMany<EffectStatus>;
  requiresTargets?: OneOrMany<MarchTarget>;
  stacking?: boolean;
};

function statChange(
  kind: "stat_buff" | "stat_debuff",
  stat: BuffableStat,
  amount: ValueFormula,
  options: StatChangeOptions,
): SkillEffect {
  return effect(kind, {
    stat,
    amount,
    duration: options.duration ?? null,
    tick: options.tick ?? null,
    healthThreshold: options.healthThreshold ?? null,
    triggers: toList(options.triggers),
    requiresStatuses: toList(options.requiresStatuses),
    requiresTargets: toList(options.requiresTargets),
    ...(options.stacking ? { stacking: true } : {}),
  });
}

export const statBuff = (
  stat: BuffableStat,
  amount: ValueFormula,
  options: StatChangeOptions = {},
): SkillEffect => statChange("stat_buff", stat, amount, options);

export const statDebuff = (
  stat: BuffableStat,
  amount: ValueFormula,
  options: StatChangeOptions = {},
): SkillEffect => statChange("stat_debuff", stat, amount, options);

export const statConvert = (
  stat: BuffableStat,
  fromStat: BuffableStat,
  amount: ValueFormula,
  options: {
    fromAmount?: ValueFormula;
    duration?: ValueFormula;
    triggers?: OneOrMany<EffectTrigger>;
  } = {},
): SkillEffect =>
  effect("stat_convert", {
    stat,
    fromStat,
    amount,
    fromAmount: options.fromAmount ?? null,
    duration: options.duration ?? null,
    triggers: toList(options.triggers),
  });

export const control = (
  status: ControlStatus,
  amount: ValueFormula | null,
  duration: ValueFormula,
  options: { chance?: ValueFormula } = {},
): SkillEffect =>
  effect("control", {
    status,
    amount,
    duration,
    chance: options.chance ?? null,
  });

type DotFields = {
  chance?: ValueFormula;
  tick?: ValueFormula;
  duration: ValueFormula;
  triggers?: OneOrMany<EffectTrigger>;
  requiresStatuses?: OneOrMany<EffectStatus>;
  fromAmount?: ValueFormula;
};

const DOT_DAMAGE_TYPES: Record<DamageOverTime, SkillDamageType> = {
  bleed: "physical",
  poison: "magical",
  burn: "magical",
};

export const dot = (
  status: DamageOverTime,
  amount: ValueFormula | null,
  fields: DotFields,
): SkillEffect =>
  effect("dot", {
    status,
    amount,
    damageType: DOT_DAMAGE_TYPES[status],
    chance: fields.chance ?? null,
    tick: fields.tick ?? null,
    duration: fields.duration,
    fromAmount: fields.fromAmount ?? null,
    triggers: toList(fields.triggers),
    requiresStatuses: toList(fields.requiresStatuses),
  });

export const bleed = (
  amount: ValueFormula | null,
  fields: DotFields,
): SkillEffect => dot("bleed", amount, fields);

export const poison = (
  amount: ValueFormula | null,
  fields: DotFields,
): SkillEffect => dot("poison", amount, fields);

export const burn = (
  amount: ValueFormula | null,
  fields: DotFields,
): SkillEffect => dot("burn", amount, fields);

export const cleave = (
  amount: ValueFormula,
  targets: ValueFormula,
  options: {
    requiresStatuses?: OneOrMany<EffectStatus>;
    triggers?: OneOrMany<EffectTrigger>;
    damageType?: SkillDamageType;
  } = {},
): SkillEffect =>
  effect("cleave", {
    amount,
    targets,
    requiresStatuses: toList(options.requiresStatuses),
    triggers: toList(options.triggers ?? "on_attack"),
    damageType: options.damageType ?? "physical",
  });

export const guaranteedCrit = (
  options: {
    triggers?: OneOrMany<EffectTrigger>;
    duration?: ValueFormula;
    requiresStatuses?: OneOrMany<EffectStatus>;
  } = {},
): SkillEffect =>
  effect("guaranteed_crit", {
    triggers: toList(options.triggers),
    duration: options.duration ?? null,
    requiresStatuses: toList(options.requiresStatuses),
  });

export const critToDot = (
  status: DamageOverTime,
  duration: ValueFormula,
): SkillEffect =>
  effect("crit_to_dot", { status, duration, triggers: ["on_crit"] });

export const dotAdvance = (
  duration: ValueFormula,
  options: { only?: DamageOverTime; from?: EffectScope } = {},
): SkillEffect =>
  effect("dot_advance", {
    duration,
    status: options.only ?? null,
    scope: options.from ?? "any",
  });

export const decoyRally = (targets: ValueFormula): SkillEffect =>
  effect("decoy_rally", { targets });

export const decoyRallyExtension = (duration: ValueFormula): SkillEffect =>
  effect("decoy_rally", { duration });
