import { BATTLE_CONFIG } from "../config/battle.config.js";

export interface AttackSpeedStats {
  agility: number;
  attackSpeedPercent: number;
}

export const NEUTRAL_ATTACKS_PER_SECOND = BATTLE_CONFIG.ATTACKS_PER_SECOND_BASE;

export interface AttributeCombatBonuses {
  normalDamageMultiplier: number;
  magicalDamageMultiplier: number;
  critChanceBonus: number;
}

export const NEUTRAL_ATTRIBUTE_BONUSES: AttributeCombatBonuses = {
  normalDamageMultiplier: 1,
  magicalDamageMultiplier: 1,
  critChanceBonus: 0,
};

export interface CombatAttributes {
  strength?: number;
  dexterity?: number;
  intelligence?: number;
}

export function attributeCombatBonuses(
  attributes: CombatAttributes,
): AttributeCombatBonuses {
  const strength = Math.max(0, attributes.strength ?? 0);
  const dexterity = Math.max(0, attributes.dexterity ?? 0);
  const intelligence = Math.max(0, attributes.intelligence ?? 0);
  return {
    normalDamageMultiplier:
      1 + strength * BATTLE_CONFIG.STRENGTH_NORMAL_DAMAGE_PER_POINT,
    magicalDamageMultiplier:
      1 + intelligence * BATTLE_CONFIG.INTELLIGENCE_MAGICAL_DAMAGE_PER_POINT,
    critChanceBonus: dexterity * BATTLE_CONFIG.DEXTERITY_CRIT_CHANCE_PER_POINT,
  };
}

type AttackSpeedSource = Partial<AttackSpeedStats> | null | undefined;

function clampAttacksPerSecond(attacksPerSecond: number): number {
  return Math.min(
    BATTLE_CONFIG.ATTACKS_PER_SECOND_MAX,
    Math.max(BATTLE_CONFIG.ATTACKS_PER_SECOND_MIN, attacksPerSecond),
  );
}

export function sumAttackSpeedStats(
  sources: AttackSpeedSource[],
): AttackSpeedStats {
  const total: AttackSpeedStats = {
    agility: 0,
    attackSpeedPercent: 0,
  };

  for (const source of sources) {
    if (!source) continue;
    total.agility += source.agility ?? 0;
    total.attackSpeedPercent += source.attackSpeedPercent ?? 0;
  }

  return total;
}

export function attackSpeedBonusFrom(agility: number): number {
  return Math.max(0, agility) * BATTLE_CONFIG.AGILITY_ATTACK_SPEED_PER_POINT;
}

export function attacksPerSecondFrom(stats: AttackSpeedStats): number {
  const agilityScale = 1 + attackSpeedBonusFrom(stats.agility);
  const percentScale = 1 + stats.attackSpeedPercent / 100;

  return clampAttacksPerSecond(
    BATTLE_CONFIG.ATTACKS_PER_SECOND_BASE * agilityScale * percentScale,
  );
}

export function resolveAttacksPerSecond(
  ...sources: AttackSpeedSource[]
): number {
  return attacksPerSecondFrom(sumAttackSpeedStats(sources));
}

export function effectiveAttacksPerSecond(
  attacksPerSecond: number,
  attackSpeedMultiplier: number,
): number {
  return clampAttacksPerSecond(attacksPerSecond * attackSpeedMultiplier);
}
