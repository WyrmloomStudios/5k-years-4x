import { and, eq, or } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  commanders,
  kingdomCommanders,
  kingdomCommanderSkills,
  kingdomCommanderTalents,
  skills,
  talents,
  type BuffableStat,
  type EffectKind,
  type GearAttributes,
  type MarchMomentum,
  type MarchTarget,
  type SkillAttribute,
  type SkillEffect,
  type SkillTargetType,
  type SkillType,
  type ValueFormula,
} from "../db/schema.js";
import {
  effectiveAttributes,
  gearAttributesByKingdomCommanderId,
  gearKit,
  gearOfCommanders,
} from "./commander-gear.js";

export type FormulaField = {
  [K in keyof SkillEffect]-?: SkillEffect[K] extends ValueFormula | null
    ? K
    : never;
}[keyof SkillEffect];

export type AttributeValues = Partial<Record<SkillAttribute, number>>;

export interface EquippedSkill {
  skillId: string;
  name: string;
  type: SkillType;
  targetType: SkillTargetType;
  rageRequirement: number;
  animationKey: string | null;
  iconKey?: string | null;
  level: number;
  effects: SkillEffect[];
  attributes: AttributeValues;
}

export function evaluateFormula(
  formula: ValueFormula,
  level: number,
  attributes: AttributeValues = {},
): number {
  let attribute = 0;
  for (const entry of formula.attributes ?? [])
    attribute += entry.coefficient * (attributes[entry.attribute] ?? 0);

  const steps = Math.max(0, level - 1);
  const curve = formula.curve;
  switch (curve.type) {
    case "geometric":
      return (curve.base + attribute) * curve.factor ** steps;
    case "table": {
      if (curve.values.length === 0) return attribute;
      const index = Math.min(Math.max(level - 1, 0), curve.values.length - 1);
      return curve.values[index]! + attribute;
    }
    default:
      return curve.base + attribute + curve.step * steps;
  }
}

export function findEffect(
  effects: SkillEffect[],
  kind: EffectKind,
): SkillEffect | null {
  return effects.find((effect) => effect.kind === kind) ?? null;
}

export function resolveEffectValue(
  kit: EquippedSkill[],
  kind: EffectKind,
  field: FormulaField,
  attributes: AttributeValues = {},
): number | null {
  let best: number | null = null;
  for (const skill of kit) {
    const formula = findEffect(skill.effects, kind)?.[field];
    if (!formula) continue;
    const value = evaluateFormula(formula, skill.level, attributes);
    if (best === null || value > best) best = value;
  }
  return best;
}

export function resolveStatPercent(
  kit: EquippedSkill[],
  stat: BuffableStat,
  target: MarchTarget | null = null,
): number {
  let percent = 0;
  for (const skill of kit) {
    for (const effect of skill.effects) {
      if (effect.kind !== "stat_buff" && effect.kind !== "stat_debuff")
        continue;
      if (effect.stat !== stat) continue;
      if (effect.duration) continue;
      if (effect.stacking) continue;
      if (effect.triggers.length > 0) continue;
      if (effect.requiresStatuses.length > 0) continue;
      if (
        effect.requiresTargets.length > 0 &&
        (target === null || !effect.requiresTargets.includes(target))
      )
        continue;
      if (!effect.amount) continue;

      const magnitude = evaluateFormula(
        effect.amount,
        skill.level,
        skill.attributes,
      );
      percent += effect.kind === "stat_debuff" ? -magnitude : magnitude;
    }
  }
  return percent;
}

export interface StandingStatLine {
  stat: BuffableStat;
  amount: number;
}

export function standingStatLines(
  effects: readonly SkillEffect[],
  level = 1,
  attributes: AttributeValues = {},
): StandingStatLine[] {
  const lines: StandingStatLine[] = [];
  for (const effect of effects) {
    if (effect.kind !== "stat_buff" && effect.kind !== "stat_debuff") continue;
    if (!effect.stat || !effect.amount) continue;
    if (effect.duration || effect.stacking) continue;
    if (effect.triggers.length > 0) continue;
    if (effect.requiresStatuses.length > 0) continue;
    if (effect.requiresTargets.length > 0) continue;
    const magnitude = evaluateFormula(effect.amount, level, attributes);
    lines.push({
      stat: effect.stat,
      amount: effect.kind === "stat_debuff" ? -magnitude : magnitude,
    });
  }
  return lines;
}

export function momentumProfile(
  kit: EquippedSkill[],
): Omit<MarchMomentum, "since"> | null {
  let profile: Omit<MarchMomentum, "since"> | null = null;
  for (const skill of kit) {
    const clock = findEffect(skill.effects, "momentum");
    if (!clock?.amount || !clock.tick) continue;
    const maxStacks = Math.floor(
      evaluateFormula(clock.amount, skill.level, skill.attributes),
    );
    const tickSeconds = evaluateFormula(
      clock.tick,
      skill.level,
      skill.attributes,
    );
    if (!(maxStacks > 0) || !(tickSeconds > 0)) continue;
    let speedPerStackPercent = 0;
    const perStack: { stat: string; amount: number }[] = [];
    for (const effect of skill.effects) {
      if (!effect.stacking || !effect.stat || !effect.amount) continue;
      if (effect.kind !== "stat_buff" && effect.kind !== "stat_debuff")
        continue;
      const magnitude = evaluateFormula(
        effect.amount,
        skill.level,
        skill.attributes,
      );
      const signed = effect.kind === "stat_debuff" ? -magnitude : magnitude;
      perStack.push({ stat: effect.stat, amount: signed });
      if (effect.stat === "marchSpeed") speedPerStackPercent += signed;
    }
    if (
      !profile ||
      maxStacks * speedPerStackPercent >
        profile.maxStacks * profile.speedPerStackPercent
    )
      profile = {
        tickSeconds,
        maxStacks,
        speedPerStackPercent,
        display: {
          skillId: skill.skillId,
          name: skill.name,
          iconKey: skill.iconKey ?? null,
          perStack,
        },
      };
  }
  return profile;
}

export function marchStatMultiplier(
  kit: EquippedSkill[],
  stat: BuffableStat,
  target: MarchTarget | null = null,
): number {
  return Math.max(0, 1 + resolveStatPercent(kit, stat, target) / 100);
}

const commanderAttributeColumns = {
  kingdomCommanderId: kingdomCommanders.id,
  commanderLevel: kingdomCommanders.level,
  starCount: kingdomCommanders.starCount,
  strength: commanders.strength,
  dexterity: commanders.dexterity,
  agility: commanders.agility,
  intelligence: commanders.intelligence,
  siege: commanders.siege,
  leadership: commanders.leadership,
} as const;

type CommanderAttributeRow = {
  [
    K in Exclude<keyof typeof commanderAttributeColumns, "kingdomCommanderId">
  ]: number;
} & { kingdomCommanderId: string };

type GearAttributesByOwner = ReadonlyMap<string, GearAttributes>;

function scaledAttributes(
  row: CommanderAttributeRow,
  gearByOwner: GearAttributesByOwner,
): AttributeValues {
  return effectiveAttributes(
    {
      strength: row.strength,
      dexterity: row.dexterity,
      agility: row.agility,
      intelligence: row.intelligence,
      siege: row.siege,
      leadership: row.leadership,
    },
    row.commanderLevel,
    row.starCount,
    gearByOwner.get(row.kingdomCommanderId),
  );
}

export interface MarchLeadership {
  commanderId?: string | null | undefined;
  lieutenantId?: string | null | undefined;
}

async function equippedSkills(
  db: DB,
  kingdomId: string,
  { commanderId, lieutenantId }: MarchLeadership,
  gearByOwner: GearAttributesByOwner,
): Promise<EquippedSkill[]> {
  const lieutenant =
    lieutenantId && lieutenantId !== commanderId ? lieutenantId : null;
  if (!commanderId && !lieutenant) return [];

  const leadership = [
    commanderId ? eq(kingdomCommanders.commanderId, commanderId) : undefined,
    lieutenant
      ? and(
          eq(kingdomCommanders.commanderId, lieutenant),
          eq(kingdomCommanderSkills.slotType, "secondary"),
        )
      : undefined,
  ].filter((condition) => condition !== undefined);

  const rows = await db
    .select({
      skillId: skills.id,
      name: skills.name,
      type: skills.type,
      targetType: skills.targetType,
      rageRequirement: skills.rageRequirement,
      iconKey: skills.iconKey,
      defaultAnimationKey: skills.defaultAnimationKey,
      customAnimationKey: kingdomCommanderSkills.customAnimationKey,
      effects: skills.effects,
      level: kingdomCommanderSkills.level,
      ...commanderAttributeColumns,
    })
    .from(kingdomCommanderSkills)
    .innerJoin(
      kingdomCommanders,
      eq(kingdomCommanderSkills.kingdomCommanderId, kingdomCommanders.id),
    )
    .innerJoin(commanders, eq(kingdomCommanders.commanderId, commanders.id))
    .innerJoin(skills, eq(kingdomCommanderSkills.skillId, skills.id))
    .where(and(eq(kingdomCommanders.kingdomId, kingdomId), or(...leadership)))
    .orderBy(kingdomCommanderSkills.slotNumber, kingdomCommanderSkills.skillId);

  return rows.map((row) => ({
    skillId: row.skillId,
    name: row.name,
    type: row.type,
    targetType: row.targetType,
    rageRequirement: row.rageRequirement,
    animationKey: row.customAnimationKey ?? row.defaultAnimationKey,
    iconKey: row.iconKey,
    level: row.level,
    effects: row.effects,
    attributes: scaledAttributes(row, gearByOwner),
  }));
}

async function investedTalents(
  db: DB,
  kingdomId: string,
  commanderId: string | null | undefined,
  gearByOwner: GearAttributesByOwner,
): Promise<EquippedSkill[]> {
  if (!commanderId) return [];

  const rows = await db
    .select({
      talentId: talents.id,
      name: talents.name,
      iconKey: talents.iconKey,
      effects: talents.effects,
      rank: kingdomCommanderTalents.rank,
      grantedSkillId: skills.id,
      grantedName: skills.name,
      grantedType: skills.type,
      grantedTargetType: skills.targetType,
      grantedRageRequirement: skills.rageRequirement,
      grantedAnimationKey: skills.defaultAnimationKey,
      grantedIconKey: skills.iconKey,
      grantedEffects: skills.effects,
      ...commanderAttributeColumns,
    })
    .from(kingdomCommanderTalents)
    .innerJoin(
      kingdomCommanders,
      eq(kingdomCommanderTalents.kingdomCommanderId, kingdomCommanders.id),
    )
    .innerJoin(commanders, eq(kingdomCommanders.commanderId, commanders.id))
    .innerJoin(talents, eq(kingdomCommanderTalents.talentId, talents.id))
    .leftJoin(skills, eq(talents.grantsSkillId, skills.id))
    .where(
      and(
        eq(kingdomCommanders.kingdomId, kingdomId),
        eq(kingdomCommanders.commanderId, commanderId),
      ),
    );

  const kit: EquippedSkill[] = [];
  for (const row of rows) {
    const attributes = scaledAttributes(row, gearByOwner);

    if (row.effects.length > 0) {
      kit.push({
        skillId: row.talentId,
        name: row.name,
        type: "passive",
        targetType: "self",
        rageRequirement: 0,
        animationKey: null,
        iconKey: row.iconKey,
        level: row.rank,
        effects: row.effects,
        attributes,
      });
    }

    if (row.grantedSkillId) {
      kit.push({
        skillId: row.grantedSkillId,
        name: row.grantedName!,
        type: row.grantedType!,
        targetType: row.grantedTargetType!,
        rageRequirement: row.grantedRageRequirement!,
        animationKey: row.grantedAnimationKey,
        iconKey: row.grantedIconKey,
        level: row.rank,
        effects: row.grantedEffects!,
        attributes,
      });
    }
  }

  return kit;
}

export async function commanderKit(
  db: DB,
  kingdomId: string,
  leadership: MarchLeadership,
): Promise<EquippedSkill[]> {
  const leaders = [leadership.commanderId, leadership.lieutenantId].filter(
    (id): id is string => typeof id === "string",
  );
  const gear = await gearOfCommanders(db, kingdomId, leaders);
  const gearByOwner = gearAttributesByKingdomCommanderId(gear);
  const equipped = await equippedSkills(db, kingdomId, leadership, gearByOwner);
  const invested = await investedTalents(
    db,
    kingdomId,
    leadership.commanderId,
    gearByOwner,
  );
  const wornByLead = await leadGear(
    db,
    kingdomId,
    leadership.commanderId,
    gear,
    gearByOwner,
  );

  return [...equipped, ...invested, ...wornByLead];
}

async function leadGear(
  db: DB,
  kingdomId: string,
  commanderId: string | null | undefined,
  gear: Awaited<ReturnType<typeof gearOfCommanders>>,
  gearByOwner: GearAttributesByOwner,
): Promise<EquippedSkill[]> {
  if (!commanderId) return [];
  const worn = gear.filter((piece) => piece.commanderId === commanderId);
  if (worn.length === 0) return [];
  const [owner] = await db
    .select(commanderAttributeColumns)
    .from(kingdomCommanders)
    .innerJoin(commanders, eq(kingdomCommanders.commanderId, commanders.id))
    .where(
      and(
        eq(kingdomCommanders.kingdomId, kingdomId),
        eq(kingdomCommanders.commanderId, commanderId),
      ),
    );
  if (!owner) return [];
  return gearKit(worn, scaledAttributes(owner, gearByOwner));
}

export async function commanderEffectValue(
  db: DB,
  kingdomId: string,
  leadership: MarchLeadership,
  kind: EffectKind,
  field: FormulaField,
  attributes: AttributeValues = {},
): Promise<number | null> {
  const kit = await commanderKit(db, kingdomId, leadership);
  return resolveEffectValue(kit, kind, field, attributes);
}
