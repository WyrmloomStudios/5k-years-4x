import {
  FORMATIONS,
  NO_FORMATION,
  holdsWhileMoving,
  isFormationKey,
  type FormationKey,
  type FormationPhase,
  type MarchFormation,
} from "../config/formation.config.js";

export interface FormationRow {
  formation: string;
  formationPhase: string;
  formationPhaseEndsAt: Date | null;
  formationFacing: number;
}

export interface EffectiveFormation {
  key: MarchFormation;
  phase: FormationPhase;
  endsAt: Date | null;
}

export interface FormationFields {
  formation: MarchFormation;
  formationPhase: FormationPhase;
  formationPhaseEndsAt: Date | null;
}

const INSTANT_UNFORM_SECONDS = 0.5;

export const CLEAR_FORMATION: FormationFields = {
  formation: NO_FORMATION,
  formationPhase: "none",
  formationPhaseEndsAt: null,
};

export function effectiveFormation(
  row: FormationRow,
  nowMs: number,
): EffectiveFormation {
  const key = row.formation;
  if (!isFormationKey(key) || row.formationPhase === "none") {
    return { key: NO_FORMATION, phase: "none", endsAt: null };
  }
  const endsAt = row.formationPhaseEndsAt;
  const ended = !endsAt || endsAt.getTime() <= nowMs;
  if (row.formationPhase === "forming") {
    return ended
      ? { key, phase: "formed", endsAt: null }
      : { key, phase: "forming", endsAt };
  }
  if (row.formationPhase === "unforming") {
    return ended
      ? { key: NO_FORMATION, phase: "none", endsAt: null }
      : { key, phase: "unforming", endsAt };
  }
  return { key, phase: "formed", endsAt: null };
}

export function unformingFields(
  row: FormationRow,
  now: Date,
): FormationFields | null {
  const current = effectiveFormation(row, now.getTime());
  if (current.key === NO_FORMATION) return null;
  const rule = FORMATIONS[current.key as FormationKey];
  if (current.phase === "unforming") {
    return {
      formation: current.key,
      formationPhase: "unforming",
      formationPhaseEndsAt: current.endsAt,
    };
  }
  let seconds: number = rule.unformSeconds;
  if (current.phase === "forming" && current.endsAt) {
    const startedMs = current.endsAt.getTime() - rule.formSeconds * 1000;
    seconds = Math.min(
      seconds,
      Math.max(0, (now.getTime() - startedMs) / 1000),
    );
  }
  if (seconds < INSTANT_UNFORM_SECONDS) return { ...CLEAR_FORMATION };
  return {
    formation: current.key,
    formationPhase: "unforming",
    formationPhaseEndsAt: new Date(now.getTime() + seconds * 1000),
  };
}

export function departurePlan(
  row: FormationRow,
  now: Date,
  force = false,
): { departAt: Date; formationFields: FormationFields } {
  if (force) return { departAt: now, formationFields: { ...CLEAR_FORMATION } };
  const current = effectiveFormation(row, now.getTime());
  if (current.phase !== "unforming" && holdsWhileMoving(current.key)) {
    return {
      departAt: now,
      formationFields: {
        formation: current.key,
        formationPhase: current.phase,
        formationPhaseEndsAt: current.endsAt,
      },
    };
  }
  const unforming = unformingFields(row, now);
  if (
    !unforming ||
    unforming.formationPhase === "none" ||
    !unforming.formationPhaseEndsAt
  ) {
    return { departAt: now, formationFields: { ...CLEAR_FORMATION } };
  }
  return {
    departAt: unforming.formationPhaseEndsAt,
    formationFields: unforming,
  };
}

export function formationSupported(
  key: FormationKey,
  groups: ReadonlyArray<{ type: string; count: number }>,
): boolean {
  const rule = FORMATIONS[key];
  const required: readonly string[] = rule.requiresTroopTypes;
  let total = 0;
  let matching = 0;
  for (const group of groups) {
    if (!(group.count > 0)) continue;
    total += group.count;
    if (required.includes(group.type)) matching += group.count;
  }
  return total > 0 && matching / total >= rule.minTroopShare;
}

export function formationWire(row: FormationRow): {
  formation: string;
  formationPhase: string;
  formationPhaseEndsAt: string;
  formationFacing: number;
} {
  return {
    formation: row.formation,
    formationPhase: row.formationPhase,
    formationPhaseEndsAt: row.formationPhaseEndsAt
      ? row.formationPhaseEndsAt.toISOString()
      : "",
    formationFacing: row.formationFacing,
  };
}

export function formationDamageTakenMultiplier(
  formation: EffectiveFormation,
  facing: number,
  defenderPosition: { x: number; y: number },
  attackerPosition: { x: number; y: number },
  attackerCavalryShare: number,
): number {
  if (formation.phase !== "formed" || formation.key === NO_FORMATION) return 1;
  const rule = FORMATIONS[formation.key as FormationKey];
  const dx = attackerPosition.x - defenderPosition.x;
  const dy = attackerPosition.y - defenderPosition.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return 1;
  const cosine = (dx * Math.cos(facing) + dy * Math.sin(facing)) / length;
  const angle = (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
  if (angle <= rule.frontArcDegrees) {
    const share = Math.max(0, Math.min(1, attackerCavalryShare));
    return (
      rule.frontDamageTaken +
      (rule.frontCavalryDamageTaken - rule.frontDamageTaken) * share
    );
  }
  if (angle >= rule.rearArcDegrees) return rule.rearDamageTaken;
  return 1;
}
