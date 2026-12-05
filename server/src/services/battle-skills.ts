import type {
  BuffableStat,
  DamageOverTime,
  EffectTrigger,
  SkillEffect,
  ValueFormula,
} from "../db/schema.js";
import { BATTLE_CONFIG, DOT_FLAVORS } from "../config/battle.config.js";
import { evaluateFormula, type EquippedSkill } from "./skill-effect.js";

export interface ActiveModifier {
  stat: BuffableStat;
  percent: number;
  expiresAt: number;
  skillId: string;
  skillLevel?: number;
  harmful?: boolean;
}

export interface TimedConversion {
  stat: BuffableStat;
  fromStat: BuffableStat;
  share: number;
  expiresAt: number;
  skillId: string;
}

export interface SkillBearer {
  skills: EquippedSkill[];
  modifiers: ActiveModifier[];
  conversions?: TimedConversion[];
  momentumStacks?: number;
  paceBonusPercent?: number;
  rage: number;
  troopGroups: Array<{ healthyCount: number; startingHealthyCount: number }>;
  dots?: Array<{
    flavor: DamageOverTime;
    remaining: number;
    expiresAt: number;
  }>;
  attacksPerSecond?: number;
}

const STAT_CHANGE_KINDS = new Set(["stat_buff", "stat_debuff"]);

export function resolveAmount(
  skill: EquippedSkill,
  formula: ValueFormula | null,
): number {
  if (!formula) return 0;
  return evaluateFormula(formula, skill.level, skill.attributes);
}

export function signedAmount(
  skill: EquippedSkill,
  effect: SkillEffect,
): number {
  const amount = resolveAmount(skill, effect.amount);
  return effect.kind === "stat_debuff" ? -amount : amount;
}

export function healthFraction(bearer: SkillBearer): number {
  let healthy = 0;
  let starting = 0;
  for (const group of bearer.troopGroups) {
    healthy += group.healthyCount;
    starting += group.startingHealthyCount;
  }
  if (starting <= 0) return 0;
  return healthy / starting;
}

const STATE_TRIGGERS: ReadonlySet<EffectTrigger> = new Set([
  "on_health_below",
  "on_health_above",
]);

export function hasEventTrigger(effect: SkillEffect): boolean {
  for (const trigger of effect.triggers) {
    if (!STATE_TRIGGERS.has(trigger)) return true;
  }
  return false;
}

export function stateGateSatisfied(
  bearer: SkillBearer,
  skill: EquippedSkill,
  effect: SkillEffect,
): boolean {
  if (effect.triggers.length === 0) return true;

  let thresholdPercent = 0;
  let currentPercent = 0;
  let healthResolved = false;

  for (const trigger of effect.triggers) {
    if (!STATE_TRIGGERS.has(trigger)) continue;
    if (!healthResolved) {
      thresholdPercent = resolveAmount(skill, effect.healthThreshold);
      currentPercent = healthFraction(bearer) * 100;
      healthResolved = true;
    }
    if (trigger === "on_health_below" && currentPercent >= thresholdPercent) {
      return false;
    }
    if (trigger === "on_health_above" && currentPercent <= thresholdPercent) {
      return false;
    }
  }
  return true;
}

export function conditionsMet(
  bearer: SkillBearer,
  skill: EquippedSkill,
  effect: SkillEffect,
): boolean {
  return !hasEventTrigger(effect) && stateGateSatisfied(bearer, skill, effect);
}

export const standingConditionsMet = stateGateSatisfied;

function standingPercent(bearer: SkillBearer, stat: BuffableStat): number {
  let percent = 0;
  for (const bonus of standingBonuses(bearer))
    if (bonus.stat === stat) percent += bonus.percent;
  return percent;
}

export function standingBonuses(bearer: SkillBearer): {
  skill: { skillId: string; name: string; level: number };
  stat: BuffableStat;
  percent: number;
  gated: boolean;
}[] {
  const bonuses: {
    skill: { skillId: string; name: string; level: number };
    stat: BuffableStat;
    percent: number;
    gated: boolean;
  }[] = [];
  for (const skill of bearer.skills) {
    if (skill.type !== "passive") continue;
    for (const effect of skill.effects) {
      if (!effect.stat) continue;
      if (!STAT_CHANGE_KINDS.has(effect.kind)) continue;
      if (effect.duration) continue;
      if (effect.stacking) continue;
      if (effect.requiresStatuses.length > 0) continue;
      if (effect.requiresTargets.length > 0) continue;
      if (hasEventTrigger(effect)) continue;
      if (!stateGateSatisfied(bearer, skill, effect)) continue;
      bonuses.push({
        skill: { skillId: skill.skillId, name: skill.name, level: skill.level },
        stat: effect.stat,
        percent: signedAmount(skill, effect),
        gated: effect.triggers.length > 0,
      });
    }
  }
  return bonuses;
}

function sourcePercent(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
  depth: number,
): number {
  if (stat === "marchSpeed" && bearer.paceBonusPercent !== undefined)
    return bearer.paceBonusPercent;
  let percent = statPercent(bearer, stat, now, depth + 1);
  if (stat === "attackSpeed" && bearer.attacksPerSecond) {
    percent +=
      (bearer.attacksPerSecond / BATTLE_CONFIG.ATTACKS_PER_SECOND_BASE - 1) *
      100;
  }
  return percent;
}

function conversionPercent(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
  depth: number,
): number {
  if (depth > 2) return 0;

  let percent = 0;
  for (const skill of bearer.skills) {
    if (skill.type !== "passive") continue;
    for (const effect of skill.effects) {
      if (effect.kind !== "stat_convert" || !effect.fromStat) continue;
      if (effect.stat === effect.fromStat) continue;
      if (effect.fromStat === stat && effect.fromAmount) {
        percent -= resolveAmount(skill, effect.fromAmount);
      }
      if (effect.stat === stat) {
        const share = resolveAmount(skill, effect.amount) / 100;
        percent +=
          share *
          Math.max(0, sourcePercent(bearer, effect.fromStat, now, depth));
      }
    }
  }
  for (const conversion of bearer.conversions ?? []) {
    if (conversion.stat !== stat || conversion.expiresAt <= now) continue;
    if (conversion.stat === conversion.fromStat) continue;
    percent +=
      conversion.share *
      Math.max(0, sourcePercent(bearer, conversion.fromStat, now, depth));
  }
  return percent;
}

export function conversionGain(
  bearer: SkillBearer,
  conversion: TimedConversion,
  now: number,
): number {
  if (conversion.expiresAt <= now) return 0;
  if (conversion.stat === conversion.fromStat) return 0;
  return (
    conversion.share *
    Math.max(0, sourcePercent(bearer, conversion.fromStat, now, 1))
  );
}

export function stackingPercent(
  bearer: SkillBearer,
  stat: BuffableStat,
): number {
  const stacks = bearer.momentumStacks ?? 0;
  if (stacks <= 0) return 0;
  let percent = 0;
  for (const skill of bearer.skills) {
    if (skill.type !== "passive") continue;
    for (const effect of skill.effects) {
      if (!effect.stacking || effect.stat !== stat) continue;
      if (!STAT_CHANGE_KINDS.has(effect.kind)) continue;
      percent += signedAmount(skill, effect) * stacks;
    }
  }
  return percent;
}

export function addConversion(
  bearer: SkillBearer,
  conversion: TimedConversion,
): void {
  const conversions = (bearer.conversions ??= []);
  const existing = conversions.find(
    (entry) =>
      entry.skillId === conversion.skillId &&
      entry.stat === conversion.stat &&
      entry.fromStat === conversion.fromStat,
  );
  if (existing) {
    existing.share = conversion.share;
    existing.expiresAt = Math.max(existing.expiresAt, conversion.expiresAt);
    return;
  }
  conversions.push({ ...conversion });
}

export function statPercent(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
  depth = 0,
): number {
  let percent = standingPercent(bearer, stat) + stackingPercent(bearer, stat);
  for (const modifier of bearer.modifiers) {
    if (modifier.stat !== stat) continue;
    if (modifier.expiresAt <= now) continue;
    percent += modifier.percent;
  }
  percent += dotFlavorPercent(bearer, stat, now);
  return percent + conversionPercent(bearer, stat, now, depth);
}

export function activeDotFlavors(
  bearer: SkillBearer,
  now: number,
): Set<DamageOverTime> {
  const flavors = new Set<DamageOverTime>();
  for (const stack of bearer.dots ?? []) {
    if (stack.remaining > 0 && stack.expiresAt > now) flavors.add(stack.flavor);
  }
  return flavors;
}

function dotFlavorPercent(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
): number {
  if (!bearer.dots || bearer.dots.length === 0) return 0;
  let percent = 0;
  for (const flavor of activeDotFlavors(bearer, now)) {
    const rule = DOT_FLAVORS[flavor].whileActive;
    if (rule && rule.stat === stat) percent += rule.percent;
  }
  return percent;
}

export function statMultiplier(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
): number {
  return Math.max(0, 1 + statPercent(bearer, stat, now) / 100);
}

export function statPoints(
  bearer: SkillBearer,
  stat: BuffableStat,
  now: number,
): number {
  return statPercent(bearer, stat, now) / 100;
}

export function addModifier(
  bearer: SkillBearer,
  stat: BuffableStat,
  percent: number,
  durationSeconds: number,
  skillId: string,
  now: number,
  options: { harmful?: boolean; skillLevel?: number } = {},
): boolean {
  const { harmful = false, skillLevel } = options;
  const expiresAt = now + durationSeconds * 1000;
  const existing = bearer.modifiers.find(
    (modifier) => modifier.stat === stat && modifier.skillId === skillId,
  );

  if (existing) {
    existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
    existing.percent = percent;
    if (harmful) existing.harmful = true;
    if (skillLevel !== undefined) existing.skillLevel = skillLevel;
    return false;
  }

  const modifier: ActiveModifier = { stat, percent, expiresAt, skillId };
  if (harmful) modifier.harmful = true;
  if (skillLevel !== undefined) modifier.skillLevel = skillLevel;
  bearer.modifiers.push(modifier);
  return true;
}

export function pruneExpiredModifiers(bearer: SkillBearer, now: number): void {
  if (bearer.conversions && bearer.conversions.length > 0)
    bearer.conversions = bearer.conversions.filter(
      (conversion) => conversion.expiresAt > now,
    );
  if (bearer.modifiers.length === 0) return;
  bearer.modifiers = bearer.modifiers.filter(
    (modifier) => modifier.expiresAt > now,
  );
}

export function readyActiveSkill(bearer: SkillBearer): EquippedSkill | null {
  for (const skill of bearer.skills) {
    if (skill.type !== "active") continue;
    if (skill.rageRequirement <= 0) continue;
    if (bearer.rage < skill.rageRequirement) continue;
    return skill;
  }
  return null;
}
