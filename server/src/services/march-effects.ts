import { BATTLE_CONFIG, DOT_FLAVORS } from "../config/battle.config.js";
import {
  FORMATIONS,
  WEDGE_FORMATION,
  isFormationKey,
} from "../config/formation.config.js";
import type { ControlStatus } from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import type { BattleArmy } from "./battle.service.js";
import { activeDotFlavors, conversionGain } from "./battle-skills.js";
import {
  chargeCooldownEndsAt,
  chargeReady,
  isArmyInMelee,
  momentumOf,
  momentumStacks,
} from "./combat-speed.js";
import { effectiveFormation, type FormationRow } from "./formation-state.js";
import type { EquippedSkill } from "./skill-effect.js";

export type MarchEffectKind = "buff" | "debuff" | "control" | "dot";

export interface MarchEffectLine {
  stat: string;
  amount: number;
  flat: boolean;
}

export interface MarchEffect {
  key: string;
  kind: MarchEffectKind;
  name: string;
  iconKey: string;
  stacks: number;
  expiresAt: number;
  lines: MarchEffectLine[];
  detail: string;
}

export interface CombatantEffects {
  combatantId: string;
  effects: MarchEffect[];
}

const CONTROL_STATUSES: ReadonlySet<ControlStatus> = new Set<ControlStatus>([
  "stun",
  "root",
  "slow",
  "silence",
  "disarm",
  "taunt",
  "fear",
  "invisible",
]);

const publishedSignatureByCombatantId = new Map<string, string>();
let publishedToRoomGeneration = -1;

export function worldEffects(
  armyId: string,
  formation: FormationRow | null,
  nowMs: number,
): MarchEffect[] {
  const effects: MarchEffect[] = [];
  const momentum = momentumEffect(armyId, momentumStacks(armyId, nowMs));
  if (momentum) effects.push(momentum);
  const formed = formationEffect(armyId, formation, nowMs);
  if (formed) effects.push(formed);
  return effects;
}

export function battleArmyEffects(
  army: BattleArmy,
  skillById: ReadonlyMap<string, EquippedSkill>,
  nowMs: number,
): MarchEffect[] {
  if (army.eliminated || army.disengaged)
    return worldEffects(army.id, army.formationRow ?? null, nowMs);

  const effects: MarchEffect[] = [];
  const momentum = momentumEffect(army.id, army.momentumStacks ?? 0);
  if (momentum) effects.push(momentum);
  const formed = formationEffect(army.id, army.formationRow ?? null, nowMs);
  if (formed) effects.push(formed);

  const bySource = new Map<string, MarchEffect>();
  const sourceEffect = (
    kind: MarchEffectKind,
    skillId: string,
  ): MarchEffect => {
    const key = `${kind}:${skillId}`;
    const existing = bySource.get(key);
    if (existing) return existing;
    const skill = skillById.get(skillId);
    const created: MarchEffect = {
      key,
      kind,
      name: skill?.name ?? "Effect",
      iconKey: skill?.iconKey ?? "",
      stacks: 0,
      expiresAt: 0,
      detail: "",
      lines: [],
    };
    bySource.set(key, created);
    return created;
  };

  for (const modifier of army.modifiers) {
    if (modifier.expiresAt <= nowMs) continue;
    const effect = sourceEffect(
      modifier.harmful ? "debuff" : "buff",
      modifier.skillId,
    );
    addLine(effect, modifier.stat, modifier.percent);
    extendTo(effect, modifier.expiresAt);
  }
  for (const conversion of army.conversions ?? []) {
    if (conversion.expiresAt <= nowMs) continue;
    const effect = sourceEffect("buff", conversion.skillId);
    addLine(effect, conversion.stat, conversionGain(army, conversion, nowMs));
    extendTo(effect, conversion.expiresAt);
  }
  effects.push(...bySource.values());

  if (army.shield && army.shield.amount > 0 && army.shield.expiresAt > nowMs) {
    effects.push({
      key: "buff:shield",
      kind: "buff",
      name: "Shield",
      iconKey: "",
      stacks: 0,
      expiresAt: finiteOrZero(army.shield.expiresAt),
      detail: "",
      lines: [
        { stat: "shield", amount: Math.round(army.shield.amount), flat: true },
      ],
    });
  }

  for (const status of army.statuses) {
    if (status.expiresAt <= nowMs) continue;
    if (!CONTROL_STATUSES.has(status.status as ControlStatus)) continue;
    effects.push({
      key: `control:${status.status}`,
      kind: status.status === "invisible" ? "buff" : "control",
      name: titleCase(status.status),
      iconKey: "",
      stacks: 0,
      expiresAt: finiteOrZero(status.expiresAt),
      detail: "",
      lines: [],
    });
  }

  for (const flavor of activeDotFlavors(army, nowMs)) {
    const live = (army.dots ?? []).filter(
      (stack) =>
        stack.flavor === flavor &&
        stack.remaining > 0 &&
        stack.expiresAt > nowMs,
    );
    const rule = DOT_FLAVORS[flavor].whileActive;
    effects.push({
      key: `dot:${flavor}`,
      kind: "dot",
      name: titleCase(flavor),
      iconKey: "",
      stacks: live.length,
      expiresAt: finiteOrZero(
        Math.max(...live.map((stack) => stack.expiresAt)),
      ),
      detail: "",
      lines: rule
        ? [{ stat: rule.stat, amount: rule.percent, flat: false }]
        : [],
    });
  }

  if (isArmyInMelee(army.id)) {
    effects.push({
      key: "debuff:melee",
      kind: "debuff",
      name: "Melee",
      iconKey: "",
      stacks: 0,
      expiresAt: 0,
      detail: "",
      lines: [
        {
          stat: "marchSpeed",
          amount: round((BATTLE_CONFIG.MELEE_MOVE_SPEED_MULTIPLIER - 1) * 100),
          flat: false,
        },
      ],
    });
  }

  return effects;
}

export function skillsInBattle(
  armies: readonly BattleArmy[],
): Map<string, EquippedSkill> {
  const skillById = new Map<string, EquippedSkill>();
  for (const army of armies)
    for (const skill of army.skills)
      if (!skillById.has(skill.skillId)) skillById.set(skill.skillId, skill);
  return skillById;
}

export function publishEffects(
  entries: readonly CombatantEffects[],
  marchIds: string[],
): void {
  if (!roomRegistry.worldRoom) return;
  if (publishedToRoomGeneration !== roomRegistry.worldRoomGeneration) {
    publishedSignatureByCombatantId.clear();
    publishedToRoomGeneration = roomRegistry.worldRoomGeneration;
  }
  const changed: CombatantEffects[] = [];
  for (const entry of entries) {
    const signature = JSON.stringify(entry.effects);
    const published = publishedSignatureByCombatantId.get(entry.combatantId);
    if (entry.effects.length === 0) {
      if (published === undefined) continue;
      publishedSignatureByCombatantId.delete(entry.combatantId);
    } else {
      if (published === signature) continue;
      publishedSignatureByCombatantId.set(entry.combatantId, signature);
    }
    changed.push(entry);
  }
  if (changed.length > 0)
    roomRegistry.broadcastCombatantEffects(changed, marchIds);
}

export function forgetEffects(combatantId: string): void {
  publishedSignatureByCombatantId.delete(combatantId);
}

function momentumEffect(armyId: string, stacks: number): MarchEffect | null {
  const momentum = momentumOf(armyId);
  if (!momentum || stacks <= 0) return null;
  const display = momentum.display;
  const perStack = display?.perStack ?? [
    { stat: "marchSpeed", amount: momentum.speedPerStackPercent },
  ];
  return {
    key: `buff:momentum:${display?.skillId ?? "momentum"}`,
    kind: "buff",
    name: display?.name ?? "Momentum",
    iconKey: display?.iconKey ?? "",
    stacks,
    expiresAt: 0,
    detail: "",
    lines: perStack.map((line) => ({
      stat: line.stat,
      amount: round(line.amount * stacks),
      flat: false,
    })),
  };
}

function formationEffect(
  armyId: string,
  row: FormationRow | null,
  nowMs: number,
): MarchEffect | null {
  if (!row) return null;
  const formation = effectiveFormation(row, nowMs);
  if (formation.phase === "none" || !isFormationKey(formation.key)) return null;
  const rule = FORMATIONS[formation.key];
  const effect: MarchEffect = {
    key: `formation:${formation.key}`,
    kind: "buff",
    name: titleCase(formation.key.replace(/_/g, " ")),
    iconKey: "",
    stacks: 0,
    expiresAt: formation.endsAt ? formation.endsAt.getTime() : 0,
    lines: [],
    detail: "",
  };
  if (formation.phase === "forming") {
    effect.detail = "Forming";
    return effect;
  }
  if (formation.phase === "unforming") {
    effect.detail = "Breaking";
    return effect;
  }

  for (const [stat, taken] of [
    ["frontDamageTaken", rule.frontDamageTaken],
    ["frontCavalryDamageTaken", rule.frontCavalryDamageTaken],
    ["rearDamageTaken", rule.rearDamageTaken],
  ] as const) {
    if (taken !== 1)
      effect.lines.push({
        stat,
        amount: round((taken - 1) * 100),
        flat: false,
      });
  }
  if (rule.stopsCharges) effect.detail = "Stops charges from the front";
  if (formation.key === WEDGE_FORMATION) {
    if (chargeReady(armyId, nowMs)) effect.detail = "Charge ready";
    else if (momentumOf(armyId))
      effect.detail = `Charge at ${BATTLE_CONFIG.WEDGE_MIN_MOMENTUM_STACKS} stacks`;
    else {
      effect.detail = "Charge recharging";
      effect.expiresAt = chargeCooldownEndsAt(armyId);
    }
  }
  return effect;
}

function addLine(effect: MarchEffect, stat: string, amount: number): void {
  const existing = effect.lines.find((line) => line.stat === stat);
  if (existing) existing.amount = round(existing.amount + amount);
  else effect.lines.push({ stat, amount: round(amount), flat: false });
}

function extendTo(effect: MarchEffect, expiresAt: number): void {
  effect.expiresAt = Math.max(effect.expiresAt, finiteOrZero(expiresAt));
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function titleCase(value: string): string {
  return value
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
