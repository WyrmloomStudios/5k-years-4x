import { BATTLE_CONFIG } from "../config/battle.config.js";
import {
  MOMENTUM_FREE_TURN_DEGREES,
  MOMENTUM_FULL_LOSS_TURN_DEGREES,
  MOMENTUM_HALT_GRACE_MS,
  MOMENTUM_TURN_RECOVERY_DEGREES_PER_SECOND,
} from "../config/march.config.js";
import type { MarchMomentum } from "../db/schema.js";

export type MomentumLoss = "melee" | "turn" | "halt";

const armiesInMelee = new Set<string>();
const momentumByArmyId = new Map<string, MarchMomentum>();
const steeringByArmyId = new Map<
  string,
  { heading: number; allowanceDegrees: number; at: number }
>();
const stoppedAtByArmyId = new Map<string, number>();
const lossReasonByArmyId = new Map<string, MomentumLoss>();
const timedSpeedByArmyId = new Map<
  string,
  { percent: number; expiresAt: number; sourceId: string }[]
>();

export function setArmyInMelee(armyId: string, inMelee: boolean): void {
  if (inMelee) armiesInMelee.add(armyId);
  else armiesInMelee.delete(armyId);
}

export function isArmyInMelee(armyId: string): boolean {
  return armiesInMelee.has(armyId);
}

export function registerMomentum(
  armyId: string,
  momentum: MarchMomentum,
): void {
  momentumByArmyId.set(armyId, momentum);
}

export function forgetMomentum(armyId: string): void {
  momentumByArmyId.delete(armyId);
  steeringByArmyId.delete(armyId);
  stoppedAtByArmyId.delete(armyId);
  lossReasonByArmyId.delete(armyId);
}

export function momentumArmyIds(): string[] {
  return [...momentumByArmyId.keys()];
}

export function momentumOf(armyId: string): MarchMomentum | undefined {
  return momentumByArmyId.get(armyId);
}

export function pacedArmyIds(): string[] {
  return [
    ...new Set([...momentumByArmyId.keys(), ...timedSpeedByArmyId.keys()]),
  ];
}

export function addTimedSpeed(
  armyId: string,
  percent: number,
  expiresAt: number,
  sourceId: string,
): void {
  const bonuses = (timedSpeedByArmyId.get(armyId) ?? []).filter(
    (bonus) => bonus.sourceId !== sourceId,
  );
  bonuses.push({ percent, expiresAt, sourceId });
  timedSpeedByArmyId.set(armyId, bonuses);
}

export function clearTimedSpeed(armyId: string): void {
  timedSpeedByArmyId.delete(armyId);
}

function timedSpeedPercent(armyId: string, nowMs: number): number {
  const bonuses = timedSpeedByArmyId.get(armyId);
  if (!bonuses) return 0;
  const live = bonuses.filter((bonus) => bonus.expiresAt > nowMs);
  if (live.length === 0) {
    timedSpeedByArmyId.delete(armyId);
    return 0;
  }
  if (live.length !== bonuses.length) timedSpeedByArmyId.set(armyId, live);
  let percent = 0;
  for (const bonus of live) percent += bonus.percent;
  return percent;
}

export function suspendMomentum(
  armyId: string,
  reason: MomentumLoss = "melee",
): MarchMomentum | null {
  const momentum = momentumByArmyId.get(armyId);
  if (!momentum || momentum.since === null) return null;
  const suspended = { ...momentum, since: null };
  momentumByArmyId.set(armyId, suspended);
  lossReasonByArmyId.set(armyId, reason);
  return suspended;
}

export function momentumLossReason(armyId: string): MomentumLoss {
  return lossReasonByArmyId.get(armyId) ?? "melee";
}

export function steerMomentum(
  armyId: string,
  heading: number | null,
  nowMs: number,
): MarchMomentum | null {
  const registered = momentumByArmyId.get(armyId);
  if (!registered) return null;
  if (armiesInMelee.has(armyId)) {
    steeringByArmyId.delete(armyId);
    stoppedAtByArmyId.delete(armyId);
    return null;
  }
  if (heading === null) {
    const stoppedAt = stoppedAtByArmyId.get(armyId) ?? nowMs;
    stoppedAtByArmyId.set(armyId, stoppedAt);
    if (nowMs - stoppedAt < MOMENTUM_HALT_GRACE_MS) return null;
    stoppedAtByArmyId.delete(armyId);
    steeringByArmyId.delete(armyId);
    return suspendMomentum(armyId, "halt");
  }

  const previous = steeringByArmyId.get(armyId);
  if (!previous || registered.since === null) {
    stoppedAtByArmyId.delete(armyId);
    steeringByArmyId.set(armyId, {
      heading,
      allowanceDegrees: MOMENTUM_FREE_TURN_DEGREES,
      at: nowMs,
    });
    return registered.since === null ? restartMomentum(armyId, nowMs) : null;
  }

  let momentum: MarchMomentum = registered;
  const stoppedAt = stoppedAtByArmyId.get(armyId);
  if (stoppedAt !== undefined) {
    stoppedAtByArmyId.delete(armyId);
    momentum = {
      ...registered,
      since: new Date(
        Date.parse(registered.since) + Math.max(0, nowMs - stoppedAt),
      ).toISOString(),
    };
  }

  const recovered = Math.min(
    MOMENTUM_FREE_TURN_DEGREES,
    previous.allowanceDegrees +
      (MOMENTUM_TURN_RECOVERY_DEGREES_PER_SECOND *
        Math.max(0, nowMs - previous.at)) /
        1000,
  );
  const turned = turnDegrees(previous.heading, heading);
  steeringByArmyId.set(armyId, {
    heading,
    allowanceDegrees: Math.max(0, recovered - turned),
    at: nowMs,
  });
  const excess = turned - recovered;
  if (excess > 0) {
    const kept = Math.max(
      0,
      1 -
        excess / (MOMENTUM_FULL_LOSS_TURN_DEGREES - MOMENTUM_FREE_TURN_DEGREES),
    );
    const built = Math.max(
      0,
      Math.min(
        nowMs - Date.parse(momentum.since!),
        momentum.maxStacks * momentum.tickSeconds * 1000,
      ),
    );
    momentum = {
      ...momentum,
      since: new Date(nowMs - built * kept).toISOString(),
    };
    lossReasonByArmyId.set(armyId, "turn");
  }
  if (momentum === registered) return null;
  momentumByArmyId.set(armyId, momentum);
  return momentum;
}

function turnDegrees(from: number, to: number): number {
  const radians = Math.abs(
    Math.atan2(Math.sin(to - from), Math.cos(to - from)),
  );
  return (radians * 180) / Math.PI;
}

export function restartMomentum(
  armyId: string,
  nowMs: number,
): MarchMomentum | null {
  const momentum = momentumByArmyId.get(armyId);
  if (!momentum) return null;
  const restarted = { ...momentum, since: new Date(nowMs).toISOString() };
  momentumByArmyId.set(armyId, restarted);
  return restarted;
}

export function momentumStacks(armyId: string, nowMs: number): number {
  const momentum = momentumByArmyId.get(armyId);
  if (!momentum || momentum.since === null || armiesInMelee.has(armyId))
    return 0;
  const tickMs = momentum.tickSeconds * 1000;
  if (!(tickMs > 0)) return 0;
  const until = Math.min(nowMs, stoppedAtByArmyId.get(armyId) ?? nowMs);
  const elapsed = until - Date.parse(momentum.since);
  if (!(elapsed > 0)) return 0;
  return Math.min(momentum.maxStacks, Math.floor(elapsed / tickMs));
}

export function momentumSpeedPercent(armyId: string, nowMs: number): number {
  const momentum = momentumByArmyId.get(armyId);
  if (!momentum) return 0;
  return momentumStacks(armyId, nowMs) * momentum.speedPerStackPercent;
}

const lastChargeAtByArmyId = new Map<string, number>();

export function noteCharge(armyId: string, nowMs: number): void {
  const cooldownMs = BATTLE_CONFIG.WEDGE_COOLDOWN_SECONDS * 1000;
  for (const [chargerId, chargedAt] of lastChargeAtByArmyId)
    if (nowMs - chargedAt >= cooldownMs) lastChargeAtByArmyId.delete(chargerId);
  lastChargeAtByArmyId.set(armyId, nowMs);
}

export function chargeReady(armyId: string, nowMs: number): boolean {
  if (momentumByArmyId.has(armyId))
    return (
      momentumStacks(armyId, nowMs) >= BATTLE_CONFIG.WEDGE_MIN_MOMENTUM_STACKS
    );
  const last = lastChargeAtByArmyId.get(armyId);
  return (
    last === undefined ||
    nowMs - last >= BATTLE_CONFIG.WEDGE_COOLDOWN_SECONDS * 1000
  );
}

export function chargeCooldownEndsAt(armyId: string): number {
  const last = lastChargeAtByArmyId.get(armyId);
  return last === undefined
    ? 0
    : last + BATTLE_CONFIG.WEDGE_COOLDOWN_SECONDS * 1000;
}

function roundPace(multiplier: number): number {
  return Math.round(multiplier * 10_000) / 10_000;
}

export function samePace(first: number, second: number): boolean {
  return Math.abs(first - second) < 0.0005;
}

export function speedBonusPercent(armyId: string, nowMs: number): number {
  return momentumSpeedPercent(armyId, nowMs) + timedSpeedPercent(armyId, nowMs);
}

export function combatSpeedMultiplier(
  armyId: string,
  nowMs: number = Date.now(),
): number {
  const melee = armiesInMelee.has(armyId)
    ? BATTLE_CONFIG.MELEE_MOVE_SPEED_MULTIPLIER
    : 1;
  const bonusPercent = speedBonusPercent(armyId, nowMs);
  return roundPace(Math.max(0, melee * (1 + bonusPercent / 100)));
}
