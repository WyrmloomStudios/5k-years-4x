import { randomUUID } from "crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { isUniqueViolation } from "../db/pg-errors.js";
import { allianceIdOfKingdom } from "./alliance-relations.js";
import {
  commanders,
  items,
  kingdomCommanders,
  kingdoms,
  kingdomStats,
  marches,
  npcDefinitions,
  npcs,
  type BuffableStat,
  type ControlStatus,
  type DamageOverTime,
  type EffectStatus,
  type EffectTrigger,
  type SkillEffect,
  type ValueFormula,
  type SkillDamageType,
  type StatusMarker,
  type TroopTypeStat,
} from "../db/schema.js";
import {
  BATTLE_CONFIG,
  DAMAGE_VARIANCE,
  DOT_FLAVORS,
} from "../config/battle.config.js";
import {
  armyLabel,
  battleTrace,
  battleTraceEnabled,
  describeFormula,
  num,
  pct,
} from "./battle-trace.js";
import {
  NPC_KILL_LOOT,
  npcLootItemKey,
  NPC_LEASH_RADIUS,
  NPC_RETURN_FALLBACK_SPEED,
  NPC_RETURN_SPEED_MULTIPLIER,
} from "../config/npc.config.js";
import { ItemService } from "./item.service.js";
import {
  applyCommanderXp,
  combatXpFor,
  LIEUTENANT_XP_FRACTION,
} from "../config/commander.config.js";
import { COMBAT_CONTACT_TOLERANCE } from "../config/march.config.js";
import {
  addTimedSpeed,
  clearTimedSpeed,
  combatSpeedMultiplier,
  isArmyInMelee,
  momentumLossReason,
  momentumStacks,
  restartMomentum,
  samePace,
  noteCharge,
  setArmyInMelee,
  speedBonusPercent,
  suspendMomentum,
} from "./combat-speed.js";
import { damage, table } from "../db/seeds/skill-effect.builders.js";
import {
  canReach,
  holdRangeOf,
  isBacklineType,
  reachOf,
} from "./combat-range.js";
import { recordCasualties } from "./battlefield.service.js";
import { FORMATIONS, type FormationKey } from "../config/formation.config.js";
import {
  CLEAR_FORMATION,
  effectiveFormation,
  formationDamageTakenMultiplier,
  formationSupported,
  formationWire,
  type FormationRow,
} from "./formation-state.js";
import {
  scheduleBattleTick,
  cancelBattleSchedule,
} from "../schedulers/battle.scheduler.js";
import { loadMarchTroops } from "../db/march-troop.helpers.js";
import {
  scheduleMarchArrival,
  scheduleMarchReturn,
} from "../schedulers/march.scheduler.js";
import { pushKingdomResources } from "./kingdom-resources.js";
import type { ResourceKey } from "../config/resource-node.config.js";
import {
  effectiveAttacksPerSecond,
  resolveAttacksPerSecond,
  NEUTRAL_ATTACKS_PER_SECOND,
  attributeCombatBonuses,
  NEUTRAL_ATTRIBUTE_BONUSES,
  type AttributeCombatBonuses,
} from "./combat-stats.js";
import { commanderKit, type EquippedSkill } from "./skill-effect.js";
import {
  commanderGearAttributes,
  effectiveAttributes,
} from "./commander-gear.js";
import {
  addConversion,
  addModifier,
  conditionsMet,
  healthFraction,
  pruneExpiredModifiers,
  standingConditionsMet,
  readyActiveSkill,
  resolveAmount,
  signedAmount,
  standingBonuses,
  stateGateSatisfied,
  statMultiplier,
  statPercent,
  statPoints,
  type ActiveModifier,
  type TimedConversion,
} from "./battle-skills.js";
import {
  BattleChronicle,
  type ChronicleLifecycle,
  type ChronicleSkill,
} from "./battle-chronicle.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  battleArmyEffects,
  publishEffects,
  skillsInBattle,
  worldEffects,
} from "./march-effects.js";
import {
  MarchService,
  PACED_LEG_COLUMNS,
  type PacedLeg,
  type Plunder,
} from "./march.service.js";
import { recomputeKingdomPower } from "./kingdom-power.js";
import { sendBattleReportMails } from "./battle-report-mail.service.js";

export interface BattleTroopGroup {
  troopId: string;
  name: string;
  type: string;
  faction: string;
  tier: number;
  attack: number;
  defense: number;
  health: number;
  power: number;
  attackRange: number;
  rolls?: CombatRollStats;
  healthyCount: number;
  woundedCount: number;
  damageCarry: number;
  healCarry: number;
  startingHealthyCount: number;
  startingWoundedCount: number;
}

export interface ActiveStatus {
  status: StatusMarker;
  expiresAt: number;
  magnitude?: number;
}

export interface CombatRollStats {
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  critChance: number;
  critDamage: number;
}

export const TROOP_BASE_ROLLS: CombatRollStats = {
  hitChance: 1,
  evasionChance: 0,
  blockChance: 0,
  critChance: 0,
  critDamage: 1,
};

export const NEUTRAL_ROLLS: CombatRollStats = {
  hitChance: 0,
  evasionChance: 0,
  blockChance: 0,
  critChance: 0,
  critDamage: 0,
};

type MarchStatus = (typeof marches.$inferSelect)["status"];

export interface BattleArmy {
  id: string;
  troopGroups: BattleTroopGroup[];
  rolls: CombatRollStats;
  rollOverrides?: Partial<CombatRollStats>;
  marchId?: string;
  kingdomId?: string;
  allianceId?: string | null;
  npcId?: string;
  statuses: ActiveStatus[];
  dots?: DotStack[];
  shield?: { amount: number; expiresAt: number };
  skills: EquippedSkill[];
  modifiers: ActiveModifier[];
  conversions?: TimedConversion[];
  momentumStacks?: number;
  chronicledMomentum?: number;
  paceBonusPercent?: number;
  standingSpeedPercent?: number;
  appliedPace?: number;
  pendingCharge?: { targetId: string; from: { x: number; y: number } };
  attributeBonuses?: AttributeCombatBonuses;
  invulnerable: boolean;
  harmless: boolean;
  eliminated: boolean;
  disengaged: boolean;
  troopsDirty: boolean;
  killsDealt: number;
  troopsHealed?: number;
  troopsWounded?: number;
  woundedDealt: number;
  rage: number;
  rageCarry?: number;
  pendingCastSkillId?: string | null;
  intervalNextAt?: Record<string, number>;
  guaranteedCritUntil?: Record<string, number>;
  attacksPerSecond: number;
  attackSpeedMultiplier: number;
  attackCredit: number;
  standoffRadius: number;
  npcX?: number;
  npcY?: number;
  npcHomeX?: number;
  npcHomeY?: number;
  moveSpeed?: number;
  npcMoving?: boolean;
  formationRow?: FormationRow;
  releasing?: Promise<void>;
  released?: boolean;
  npcCleanup?: Promise<void>;
  newDebuffs?: string[];
  debuffShownAt?: Record<string, number>;
  newProcs?: { skillId: string; skillName: string }[];
  procShownAt?: Record<string, number>;
  activeGatedSkillIds?: Set<string>;
  chronicledFormation?: string | null;
  previousStatus?: MarchStatus;
  commanderProgress?: BattleCommanderProgress[];
}

export interface BattleCommanderProgress {
  kingdomCommanderId: string;
  kingdomId: string;
  name: string;
  level: number;
  experience: number;
  starCount?: number;
  xpShare: number;
}

export interface BattleRewards {
  items: Map<string, number>;
  resources: Map<string, number>;
}

export interface CommanderXpAward {
  armyId: string;
  kingdomCommanderId: string;
  kingdomId: string;
  name: string;
  gainedXp: number;
  levelBefore: number;
  level: number;
  experience: number;
  leveledUp: boolean;
}

export function syncKingdomAlliance(
  kingdomId: string,
  allianceId: string | null,
): void {
  for (const state of activeBattles.values()) {
    const touched = state.armies.filter((army) => army.kingdomId === kingdomId);
    if (touched.length === 0) continue;

    for (const army of touched) {
      army.allianceId = allianceId;
      const opponentIds = [...(state.engagements.get(army.id) ?? [])];
      for (const opponentId of opponentIds) {
        const opponent = state.armies.find((entry) => entry.id === opponentId);
        if (opponent && !areHostile(army, opponent)) {
          removeEngagement(state.engagements, army.id, opponent.id);
        }
      }
    }
  }
}

export function areHostile(first: BattleArmy, second: BattleArmy): boolean {
  if (first.id === second.id) return false;
  if (!first.kingdomId || !second.kingdomId) return true;
  if (first.kingdomId === second.kingdomId) return false;
  return !(first.allianceId && first.allianceId === second.allianceId);
}

export type BattleDamageType = SkillDamageType | "normal";

const TROOP_DAMAGE_TYPE: BattleDamageType = "normal";
const DEFAULT_SKILL_DAMAGE_TYPE: BattleDamageType = "physical";

export type HitOutcome = "dodge" | "block" | "absorb";

export interface BattleDamageHit {
  amount: number;
  hp: number;
  type: BattleDamageType;
  isCrit: boolean;
  skill?: boolean;
  dot?: DamageOverTime;
  outcome?: HitOutcome;
}

export interface DotStack {
  flavor: DamageOverTime;
  sourceArmyId: string;
  skillId: string;
  damageType: BattleDamageType;
  remaining: number;
  tickMs: number;
  nextTickAt: number;
  expiresAt: number;
}

export interface BattleCasualtyResult {
  totalHealthyRemaining: number;
  totalNewDead: number;
  totalNewWounded: number;
  totalDamageTaken: number;
  incomingHp: number;
  absorbedHp: number;
}

export interface BattleSideIdentity {
  marchId?: string;
  kingdomId?: string;
  npcId?: string;
}

export interface BattleTurnArmyRecord {
  armyId: string;
  damageDealt: number;
  deadTaken: number;
  woundedTaken: number;
  healthyAfter: number;
}

export interface BattleTurnCastRecord {
  armyId: string;
  skillName: string;
}

export interface BattleTurnRecord {
  turnNumber: number;
  armies: BattleTurnArmyRecord[];
  casts: BattleTurnCastRecord[];
}

export interface BattleEndedArmy extends BattleSideIdentity {
  armyId: string;
  won: boolean;
}

export interface BattleEndedEvent {
  battleId: string;
  armies: BattleEndedArmy[];
}

export interface BattleReportArmy extends BattleEndedArmy {
  troopGroups: {
    troopId: string;
    name: string;
    type: string;
    healthyCount: number;
    woundedCount: number;
  }[];
}

export interface BattleReport {
  battleId: string;
  totalTurns: number;
  startedAt: string;
  endedAt: string;
  armies: BattleReportArmy[];
  turnHistory: BattleTurnRecord[];
}

interface KingdomStatsDelta {
  kills: number;
  deaths: number;
  woundedGiven: number;
  woundedReceived: number;
}

export type EngagementGraph = Map<string, Set<string>>;

export function edgeKey(firstArmyId: string, secondArmyId: string): string {
  return firstArmyId < secondArmyId
    ? `${firstArmyId}|${secondArmyId}`
    : `${secondArmyId}|${firstArmyId}`;
}

export function addEngagement(
  graph: EngagementGraph,
  firstArmyId: string,
  secondArmyId: string,
): void {
  if (!graph.has(firstArmyId)) graph.set(firstArmyId, new Set());
  if (!graph.has(secondArmyId)) graph.set(secondArmyId, new Set());
  graph.get(firstArmyId)!.add(secondArmyId);
  graph.get(secondArmyId)!.add(firstArmyId);
}

function removeEngagement(
  graph: EngagementGraph,
  firstArmyId: string,
  secondArmyId: string,
): void {
  graph.get(firstArmyId)?.delete(secondArmyId);
  graph.get(secondArmyId)?.delete(firstArmyId);
}

function removeAllEngagements(graph: EngagementGraph, armyId: string): void {
  const opponents = graph.get(armyId);
  if (opponents) {
    for (const opponentId of opponents) {
      graph.get(opponentId)?.delete(armyId);
    }
  }
  graph.delete(armyId);
}

export class BattleState {
  battleId: string = randomUUID();
  currentTurn: number = 0;
  armies: BattleArmy[] = [];
  engagements: EngagementGraph = new Map();
  foughtWith: EngagementGraph = new Map();
  startedAt: Date = new Date();
  turnHistory: BattleTurnRecord[] = [];
  chronicle = new BattleChronicle((armyId) => [
    ...(this.engagements.get(armyId) ?? []),
  ]);
  pendingKingdomStats = new Map<string, KingdomStatsDelta>();

  recordTurn(record: BattleTurnRecord): void {
    this.turnHistory.push(record);
    const overflow = this.turnHistory.length - BATTLE_CONFIG.TURN_HISTORY_LIMIT;
    if (overflow > 0) this.turnHistory.splice(0, overflow);
  }

  stalledTurnsByEdge = new Map<string, number>();
  damageDealtTo = new Map<string, Map<string, number>>();
  lastPositionByArmyId = new Map<string, { x: number; y: number }>();
  positionsThisTick = new Map<string, { x: number; y: number } | null>();
  facingByArmyId = new Map<string, number>();
  chargeOrigins = new Map<string, { x: number; y: number }>();
  rewardsByArmyId = new Map<string, BattleRewards>();

  rewardsFor(armyId: string): BattleRewards {
    let rewards = this.rewardsByArmyId.get(armyId);
    if (!rewards) {
      rewards = { items: new Map(), resources: new Map() };
      this.rewardsByArmyId.set(armyId, rewards);
    }
    return rewards;
  }

  creditReward(
    armyId: string,
    bucket: "items" | "resources",
    key: string,
    amount: number,
  ): void {
    if (!(amount > 0)) return;
    const rewards = this.rewardsFor(armyId)[bucket];
    rewards.set(key, (rewards.get(key) ?? 0) + amount);
  }

  damageExchanged(firstArmyId: string, secondArmyId: string): number {
    return (
      (this.damageDealtTo.get(firstArmyId)?.get(secondArmyId) ?? 0) +
      (this.damageDealtTo.get(secondArmyId)?.get(firstArmyId) ?? 0)
    );
  }

  recordDamageDealt(
    attackerArmyId: string,
    defenderArmyId: string,
    bodies: number,
  ): void {
    if (bodies <= 0) return;
    const byAttacker =
      this.damageDealtTo.get(defenderArmyId) ?? new Map<string, number>();
    byAttacker.set(
      attackerArmyId,
      (byAttacker.get(attackerArmyId) ?? 0) + bodies,
    );
    this.damageDealtTo.set(defenderArmyId, byAttacker);
  }

  edgeFatigueMultiplier(firstArmyId: string, secondArmyId: string): number {
    const stalledTurns =
      this.stalledTurnsByEdge.get(edgeKey(firstArmyId, secondArmyId)) ?? 0;
    const stalledSeconds = stalledTurns * BATTLE_CONFIG.TICK_SECONDS;
    return 1 + stalledSeconds * BATTLE_CONFIG.STALL_FATIGUE_RAMP_PER_SECOND;
  }

  engagedArmies(): BattleArmy[] {
    return this.armies.filter(
      (army) =>
        !army.eliminated && !army.disengaged && sumHealthyTroops(army) > 0,
    );
  }

  hasAnyEngagement(): boolean {
    for (const opponents of this.engagements.values()) {
      if (opponents.size > 0) return true;
    }
    return false;
  }
}

const activeBattles = new Map<string, BattleState>();

const devRollOverrides = new Map<string, Partial<CombatRollStats>>();

export function setKingdomRollOverride(
  kingdomId: string,
  override: Partial<CombatRollStats> | null,
): number {
  if (override) devRollOverrides.set(kingdomId, override);
  else devRollOverrides.delete(kingdomId);

  let updated = 0;
  for (const state of activeBattles.values()) {
    for (const army of state.armies) {
      if (army.kingdomId !== kingdomId || !army.marchId) continue;
      if (override) army.rollOverrides = { ...override };
      else delete army.rollOverrides;
      updated += 1;
    }
  }
  return updated;
}

export function kingdomRollOverride(
  kingdomId: string,
): Partial<CombatRollStats> | undefined {
  return devRollOverrides.get(kingdomId);
}
const battleIdByParticipant = new Map<string, string>();

export function getEngagedKingdomIdsFor(participantId: string): string[] {
  const battleId = battleIdByParticipant.get(participantId);
  if (!battleId) return [];

  const state = activeBattles.get(battleId);
  if (!state) return [];

  return engagedKingdomIds(state);
}

export function getBattleState(battleId: string): BattleState | undefined {
  return activeBattles.get(battleId);
}

function forgetParticipant(participantId: string, battleId: string): void {
  if (battleIdByParticipant.get(participantId) === battleId)
    battleIdByParticipant.delete(participantId);
}

const npcCleanups = new Map<string, Promise<void>>();

function trackNpcCleanup(npcId: string, cleanup: Promise<void>): void {
  const tracked: Promise<void> = cleanup
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      if (npcCleanups.get(npcId) === tracked) npcCleanups.delete(npcId);
    });
  npcCleanups.set(npcId, tracked);
}

function startNpcCleanups(state: BattleState): void {
  for (const army of state.armies) {
    if (army.npcId && !army.released)
      void settleArmyFighting(army).catch(() => undefined);
  }
}

function settleArmyFighting(army: BattleArmy): Promise<void> {
  const momentumSaved = syncMelee(army, false, Date.now());
  clearTimedSpeed(army.id);
  if (!army.npcId) return momentumSaved.then(() => settleMarchFighting(army));
  if (army.npcCleanup) return army.npcCleanup;
  const cleanup = clearArmyFighting(army);
  army.npcCleanup = cleanup;
  cleanup.catch(() => {
    if (army.npcCleanup === cleanup) delete army.npcCleanup;
  });
  trackNpcCleanup(army.npcId, cleanup);
  return cleanup;
}

async function settleMarchFighting(army: BattleArmy): Promise<void> {
  await clearArmyFighting(army);
  await restoreMarchPace(army);
}

export async function npcCleanupSettled(npcId: string): Promise<void> {
  let pending = npcCleanups.get(npcId);
  while (pending) {
    await pending;
    const next = npcCleanups.get(npcId);
    pending = next !== pending ? next : undefined;
  }
}

export function findBattleIdByParticipant(
  participantId: string,
): string | undefined {
  return battleIdByParticipant.get(participantId);
}

function sumHealthyTroops(army: BattleArmy): number {
  let total = 0;
  for (const troopGroup of army.troopGroups) {
    total += troopGroup.healthyCount;
  }
  return total;
}

export function frontlineTroopGroups(army: BattleArmy): BattleTroopGroup[] {
  const fightingGroups = army.troopGroups.filter(
    (group) => group.healthyCount > 0,
  );
  const meleeGroups = fightingGroups.filter(
    (group) => !BATTLE_CONFIG.BACKLINE_TYPES.includes(group.type),
  );
  return meleeGroups.length > 0 ? meleeGroups : fightingGroups;
}

function counterMultiplierAgainst(
  attackerType: string,
  defenderFrontline: BattleTroopGroup[],
): number {
  const counterTable = BATTLE_CONFIG.COUNTER_DAMAGE_MULTIPLIERS[attackerType];
  if (!counterTable) return 1;

  const frontlineTotal = defenderFrontline.reduce(
    (sum, group) => sum + group.healthyCount,
    0,
  );
  if (frontlineTotal <= 0) return 1;

  return defenderFrontline.reduce(
    (sum, group) =>
      sum +
      (group.healthyCount / frontlineTotal) * (counterTable[group.type] ?? 1),
    0,
  );
}

function troopTypeStat(
  troopType: string,
  facet: "Attack" | "Defense" | "Health",
): TroopTypeStat {
  return `${troopType}${facet}` as TroopTypeStat;
}

export function rangedGroupsOf(army: BattleArmy) {
  return army.troopGroups.map((group) => ({
    type: group.type,
    count: group.healthyCount,
    attackRange: group.attackRange,
  }));
}

export function reachOfArmy(army: BattleArmy): number {
  return reachOf(rangedGroupsOf(army));
}

export function holdRangeOfArmy(army: BattleArmy): number {
  return holdRangeOf(rangedGroupsOf(army));
}

export type EdgeDistanceOf = (
  firstArmyId: string,
  secondArmyId: string,
) => number;

function groupCanFire(
  group: BattleTroopGroup,
  edgeDistance: number,
  armyMoving: boolean,
): boolean {
  if (!canReach(group.attackRange, edgeDistance)) return false;
  return !(armyMoving && isBacklineType(group.type));
}

function effectiveAttackPool(
  damagingArmy: BattleArmy,
  defendingArmy: BattleArmy,
  now: number,
  edgeDistance = 0,
  armyMoving = false,
): number {
  const defenderFrontline = frontlineTroopGroups(defendingArmy);
  const attackScale = statMultiplier(damagingArmy, "attack", now);
  return damagingArmy.troopGroups.reduce(
    (sum, group) =>
      sum +
      (groupCanFire(group, edgeDistance, armyMoving) ? group.healthyCount : 0) *
        group.attack *
        attackScale *
        statMultiplier(damagingArmy, troopTypeStat(group.type, "Attack"), now) *
        counterMultiplierAgainst(group.type, defenderFrontline),
    0,
  );
}

export function frontlineDefense(
  defendingArmy: BattleArmy,
  now: number,
): number {
  const defenseScale = statMultiplier(defendingArmy, "defense", now);
  return (
    frontlineTroopGroups(defendingArmy).reduce(
      (sum, group) =>
        sum +
        group.healthyCount *
          group.defense *
          statMultiplier(
            defendingArmy,
            troopTypeStat(group.type, "Defense"),
            now,
          ),
      0,
    ) * defenseScale
  );
}

function getDamageDealtThisTurn(
  effectiveAttack: number,
  defendingArmy: BattleArmy,
  baseDamage: number,
  now: number,
): number {
  const totalDefense = frontlineDefense(defendingArmy, now);

  if (effectiveAttack <= 0) return 0;

  const ratio = effectiveAttack / (effectiveAttack + totalDefense);
  const damageDealt = ratio ** BATTLE_CONFIG.RATIO_EXPONENT * baseDamage;

  return Math.max(1, Math.floor(damageDealt));
}

function clampChance(chance: number): number {
  return Math.min(1, Math.max(0, chance));
}

export type RollScope = "offense" | "defense";

export function troopRolls(groups: BattleTroopGroup[]): CombatRollStats {
  const total: CombatRollStats = { ...NEUTRAL_ROLLS };
  let weight = 0;
  for (const group of groups) {
    if (group.healthyCount <= 0) continue;
    const rolls = group.rolls ?? TROOP_BASE_ROLLS;
    total.hitChance += rolls.hitChance * group.healthyCount;
    total.evasionChance += rolls.evasionChance * group.healthyCount;
    total.blockChance += rolls.blockChance * group.healthyCount;
    total.critChance += rolls.critChance * group.healthyCount;
    total.critDamage += rolls.critDamage * group.healthyCount;
    weight += group.healthyCount;
  }
  if (weight <= 0) return { ...TROOP_BASE_ROLLS };
  return {
    hitChance: total.hitChance / weight,
    evasionChance: total.evasionChance / weight,
    blockChance: total.blockChance / weight,
    critChance: total.critChance / weight,
    critDamage: total.critDamage / weight,
  };
}

export function effectiveRolls(
  army: BattleArmy,
  now: number,
  scope: RollScope = "offense",
): CombatRollStats {
  const base = troopRolls(
    scope === "defense" ? frontlineTroopGroups(army) : army.troopGroups,
  );
  const forced = army.rollOverrides ?? {};
  return {
    hitChance: clampChance(
      forced.hitChance ??
        base.hitChance +
          army.rolls.hitChance +
          statPoints(army, "hitChance", now),
    ),
    evasionChance: clampChance(
      forced.evasionChance ??
        base.evasionChance +
          army.rolls.evasionChance +
          statPoints(army, "evasionChance", now),
    ),
    blockChance: clampChance(
      forced.blockChance ??
        base.blockChance +
          army.rolls.blockChance +
          statPoints(army, "blockChance", now),
    ),
    critChance: clampChance(
      forced.critChance ??
        base.critChance +
          army.rolls.critChance +
          statPoints(army, "critChance", now),
    ),
    critDamage: Math.max(
      1,
      forced.critDamage ??
        base.critDamage +
          army.rolls.critDamage +
          statPoints(army, "critDamage", now),
    ),
  };
}

function offensiveRollMultiplier(rolls: CombatRollStats): number {
  return rolls.hitChance;
}

export function attributeDamageMultiplier(
  army: BattleArmy,
  damageType: BattleDamageType,
): number {
  const bonuses = army.attributeBonuses;
  if (!bonuses) return 1;
  if (damageType === "normal") return bonuses.normalDamageMultiplier;
  if (damageType === "magical") return bonuses.magicalDamageMultiplier;
  return 1;
}

export type RandomSource = () => number;

export interface SwingCrit {
  multiplier: number;
  isCrit: boolean;
}

export function rollDamageVariance(band: number, random: RandomSource): number {
  if (band <= 0) return 1;
  return 1 + (random() * 2 - 1) * band;
}

export function resolveSwingCrit(
  rolls: CombatRollStats,
  random: RandomSource,
): SwingCrit {
  if (rolls.critChance <= 0) return { multiplier: 1, isCrit: false };
  const isCrit = rolls.critChance >= 1 || random() < rolls.critChance;
  return { multiplier: isCrit ? rolls.critDamage : 1, isCrit };
}

export function guaranteedCritRolls(rolls: CombatRollStats): CombatRollStats {
  return { ...rolls, hitChance: 1, critChance: 1 };
}

function defensiveRollMultiplier(rolls: CombatRollStats): number {
  return Math.max(
    0,
    (1 - rolls.evasionChance) *
      (1 - rolls.blockChance * BATTLE_CONFIG.BLOCK_DAMAGE_REDUCTION),
  );
}

export interface PairSwing {
  damage: number;
  isCrit: boolean;
  variance?: number;
  evaded: boolean;
  blocked: boolean;
}

export interface PairDamageDetail {
  attacks: number;
  effectiveAttack: number;
  defense: number;
  share: number;
  pairMultiplier: number;
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  damageTakenMultiplier: number;
  attributeMultiplier: number;
  swingBase: number;
}

export interface PairDamage {
  fromArmyId: string;
  toArmyId: string;
  damage: number;
  swings: PairSwing[];
  detail?: PairDamageDetail;
  deferredDot?: {
    amount: number;
    skillId: string;
    flavor: DamageOverTime;
    durationSeconds: number;
  };
}

export function drainTurnAttacks(
  army: BattleArmy,
  now: number = Date.now(),
): number {
  const attacksPerSecond = effectiveAttacksPerSecond(
    army.attacksPerSecond,
    army.attackSpeedMultiplier * statMultiplier(army, "attackSpeed", now),
  );
  if (attacksPerSecond <= 0) return 0;

  army.attackCredit += attacksPerSecond * BATTLE_CONFIG.TICK_SECONDS;

  const attacks = Math.min(
    Math.floor(army.attackCredit),
    BATTLE_CONFIG.MAX_ATTACKS_PER_TURN,
  );
  army.attackCredit -= attacks;

  return attacks;
}

export function computeTurnDamage(
  armies: BattleArmy[],
  engagements: EngagementGraph,
  now: number,
  pairDamageMultiplier: (
    attackerArmyId: string,
    defenderArmyId: string,
  ) => number = () => 1,
  attacksThisTurn: (armyId: string) => number = () => 1,
  random: RandomSource = Math.random,
  edgeDistanceOf: EdgeDistanceOf = () => 0,
  isMoving: (armyId: string) => boolean = () => false,
): PairDamage[] {
  const engaged = armies.filter(
    (army) =>
      !army.eliminated && !army.disengaged && sumHealthyTroops(army) > 0,
  );
  const engagedById = new Map(engaged.map((army) => [army.id, army]));

  const rollsByArmyId = new Map<string, CombatRollStats>();
  const rollsFor = (target: BattleArmy, scope: RollScope): CombatRollStats => {
    const key = `${target.id}:${scope}`;
    let rolls = rollsByArmyId.get(key);
    if (!rolls) {
      rolls = effectiveRolls(target, now, scope);
      rollsByArmyId.set(key, rolls);
    }
    return rolls;
  };

  const pairs: PairDamage[] = [];
  for (const army of engaged) {
    if (army.harmless) continue;
    if (isAttackSuppressed(army, now)) continue;

    const attacks = attacksThisTurn(army.id);
    if (attacks <= 0) continue;

    const opponentIds = engagements.get(army.id);
    if (!opponentIds || opponentIds.size === 0) continue;

    const enemies: BattleArmy[] = [];
    for (const opponentId of opponentIds) {
      const enemy = engagedById.get(opponentId);
      if (enemy) enemies.push(enemy);
    }
    if (enemies.length === 0) continue;

    const totalEnemyHealthy = enemies.reduce(
      (sum, enemy) => sum + sumHealthyTroops(enemy),
      0,
    );
    const attackerRolls = rollsFor(army, "offense");
    const critDot = critToDotOf(army);

    for (const enemy of enemies) {
      const share =
        totalEnemyHealthy > 0
          ? sumHealthyTroops(enemy) / totalEnemyHealthy
          : 1 / enemies.length;
      const effectiveAttack = effectiveAttackPool(
        army,
        enemy,
        now,
        edgeDistanceOf(army.id, enemy.id),
        isMoving(army.id),
      );
      if (effectiveAttack <= 0) continue;
      const damageBudget =
        effectiveAttack * BATTLE_CONFIG.DAMAGE_PER_TROOP_ATTACK_POINT;
      const defenderRolls = rollsFor(enemy, "defense");
      const attributeMultiplier = attributeDamageMultiplier(
        army,
        TROOP_DAMAGE_TYPE,
      );
      const swingBase =
        damageBudget *
        share *
        pairDamageMultiplier(army.id, enemy.id) *
        offensiveRollMultiplier(attackerRolls) *
        defensiveRollMultiplier(defenderRolls) *
        statMultiplier(enemy, "damageTaken", now) *
        attributeMultiplier;

      const swings: PairSwing[] = [];
      let damage = 0;
      let deferred = 0;
      for (let swingIndex = 0; swingIndex < attacks; swingIndex++) {
        const crit = resolveSwingCrit(attackerRolls, random);
        const variance = rollDamageVariance(DAMAGE_VARIANCE.swing, random);
        let swingDamage = getDamageDealtThisTurn(
          effectiveAttack,
          enemy,
          swingBase * crit.multiplier * variance,
          now,
        );
        let isCrit = crit.isCrit;
        if (critDot && crit.multiplier > 1) {
          const plain = getDamageDealtThisTurn(
            effectiveAttack,
            enemy,
            swingBase * variance,
            now,
          );
          deferred += swingDamage - plain;
          swingDamage = plain;
          isCrit = false;
        }
        const evaded =
          defenderRolls.evasionChance > 0 &&
          random() < defenderRolls.evasionChance;
        const blocked =
          !evaded &&
          defenderRolls.blockChance > 0 &&
          random() < defenderRolls.blockChance;
        swings.push({
          damage: swingDamage,
          isCrit,
          variance,
          evaded,
          blocked,
        });
        damage += swingDamage;
      }

      const entry: PairDamage = {
        fromArmyId: army.id,
        toArmyId: enemy.id,
        damage,
        swings,
      };
      if (critDot && deferred > 0) {
        entry.deferredDot = {
          amount: deferred,
          skillId: critDot.skill.skillId,
          flavor: critDot.flavor,
          durationSeconds: critDot.durationSeconds,
        };
      }
      if (battleTraceEnabled()) {
        entry.detail = {
          attacks,
          effectiveAttack,
          defense: frontlineDefense(enemy, now),
          share,
          pairMultiplier: pairDamageMultiplier(army.id, enemy.id),
          hitChance: attackerRolls.hitChance,
          evasionChance: defenderRolls.evasionChance,
          blockChance: defenderRolls.blockChance,
          damageTakenMultiplier: statMultiplier(enemy, "damageTaken", now),
          attributeMultiplier,
          swingBase,
        };
      }
      pairs.push(entry);
    }
  }
  return pairs;
}

export function hasActiveStatus(
  army: BattleArmy,
  status: StatusMarker,
  now: number,
): boolean {
  return army.statuses.some(
    (entry) => entry.status === status && entry.expiresAt > now,
  );
}

export function hasAllStatuses(
  army: BattleArmy,
  statuses: readonly string[],
  now: number,
): boolean {
  return statuses.every(
    (status) =>
      army.statuses.some(
        (entry) => entry.status === status && entry.expiresAt > now,
      ) ||
      (army.dots ?? []).some(
        (stack) => stack.flavor === status && stack.expiresAt >= now,
      ),
  );
}

function pruneExpiredStatuses(army: BattleArmy, now: number): void {
  army.statuses = army.statuses.filter((entry) => entry.expiresAt > now);
}

function isAttackSuppressed(army: BattleArmy, now: number): boolean {
  return (
    hasActiveStatus(army, "stun", now) || hasActiveStatus(army, "disarm", now)
  );
}

export function applyStatus(
  army: BattleArmy,
  status: StatusMarker,
  durationSeconds: number,
  magnitude?: number,
  now: number = Date.now(),
): void {
  const expiresAt = now + durationSeconds * 1000;
  const existing = army.statuses.find((entry) => entry.status === status);

  if (existing) {
    existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
    if (magnitude !== undefined) existing.magnitude = magnitude;
    return;
  }

  const entry: ActiveStatus = { status, expiresAt };
  if (magnitude !== undefined) entry.magnitude = magnitude;
  army.statuses.push(entry);
  if (CLEANSABLE_STATUSES.has(status)) noteDebuff(army, status, now);
}

function claimPopup(
  shownAt: Record<string, number>,
  key: string,
  now: number,
  cooldownSeconds: number,
): boolean {
  const last = shownAt[key];
  if (last !== undefined && now - last < cooldownSeconds * 1000) return false;
  shownAt[key] = now;
  return true;
}

function noteDebuff(army: BattleArmy, debuff: string, now: number): void {
  army.debuffShownAt ??= {};
  if (
    !claimPopup(
      army.debuffShownAt,
      debuff,
      now,
      BATTLE_CONFIG.DEBUFF_POPUP_COOLDOWN_SECONDS,
    )
  )
    return;
  (army.newDebuffs ??= []).push(debuff);
}

function noteSkillProc(
  army: BattleArmy,
  skill: { skillId: string; name: string },
  now: number,
): boolean {
  army.procShownAt ??= {};
  if (
    !claimPopup(
      army.procShownAt,
      skill.skillId,
      now,
      BATTLE_CONFIG.SKILL_PROC_POPUP_COOLDOWN_SECONDS,
    )
  )
    return false;
  (army.newProcs ??= []).push({
    skillId: skill.skillId,
    skillName: skill.name,
  });
  return true;
}

function opponentsOf(state: BattleState, armyId: string): string[] {
  return [...(state.engagements.get(armyId) ?? [])];
}

function chronicleFormations(state: BattleState, nowMs: number): void {
  for (const army of state.engagedArmies()) {
    if (!army.formationRow) continue;
    const formation = effectiveFormation(army.formationRow, nowMs);
    const formed = formation.phase === "formed" ? formation.key : null;
    const previous = army.chronicledFormation;
    army.chronicledFormation = formed;
    if (previous === formed) continue;
    if (previous === undefined && formed === null) continue;
    if (formed !== null)
      state.chronicle.formation(
        state.currentTurn,
        army.id,
        formed,
        "formed",
        opponentsOf(state, army.id),
      );
    else if (previous)
      state.chronicle.formation(
        state.currentTurn,
        army.id,
        previous,
        "broken",
        opponentsOf(state, army.id),
      );
  }
}

function tookAttackThisTick(ledger: TurnDamageLedger, armyId: string): boolean {
  return (ledger.hits.get(armyId) ?? []).some(
    (hit) => !hit.dot && (hit.amount > 0 || hit.outcome === "absorb"),
  );
}

export async function interruptFormingUnderAttack(
  state: BattleState,
  ledger: TurnDamageLedger,
  nowMs: number,
): Promise<void> {
  for (const army of state.engagedArmies()) {
    if (!army.marchId || !army.formationRow) continue;
    const forming = effectiveFormation(army.formationRow, nowMs);
    if (forming.phase !== "forming" || !forming.endsAt) continue;
    if (!tookAttackThisTick(ledger, army.id)) continue;

    const [interrupted] = await db
      .update(marches)
      .set({ ...CLEAR_FORMATION })
      .where(
        and(
          eq(marches.id, army.marchId),
          eq(marches.formationPhase, "forming"),
          sql`date_trunc('milliseconds', ${marches.formationPhaseEndsAt}) = ${forming.endsAt.toISOString()}::timestamp`,
        ),
      )
      .returning({
        formation: marches.formation,
        formationPhase: marches.formationPhase,
        formationPhaseEndsAt: marches.formationPhaseEndsAt,
        formationFacing: marches.formationFacing,
      });
    if (!interrupted) continue;

    army.formationRow = { ...army.formationRow, ...CLEAR_FORMATION };
    state.chronicle.formation(
      state.currentTurn,
      army.id,
      forming.key,
      "interrupted",
      opponentsOf(state, army.id),
    );
    noteDebuff(army, "interrupted", nowMs);
    roomRegistry.broadcastMarchFormationChanged(
      army.marchId,
      formationWire(interrupted),
    );
  }
}

export function announceGatedPassives(state: BattleState, now: number): void {
  for (const army of state.armies) {
    if (army.eliminated) continue;
    const active = new Map<
      string,
      {
        skill: { skillId: string; name: string; level: number };
        bonuses: { stat: BuffableStat; percent: number }[];
      }
    >();
    for (const bonus of standingBonuses(army)) {
      if (!bonus.gated) continue;
      const group = active.get(bonus.skill.skillId) ?? {
        skill: bonus.skill,
        bonuses: [],
      };
      group.bonuses.push({ stat: bonus.stat, percent: bonus.percent });
      active.set(bonus.skill.skillId, group);
    }
    const previous = army.activeGatedSkillIds;
    army.activeGatedSkillIds = new Set(active.keys());
    if (!previous) continue;
    for (const skillId of previous) {
      if (active.has(skillId)) continue;
      const faded = army.skills.find((skill) => skill.skillId === skillId);
      if (faded) state.chronicle.deactivate(state.currentTurn, army.id, faded);
    }
    for (const [skillId, group] of active) {
      if (previous.has(skillId)) continue;
      noteSkillProc(army, group.skill, now);
      state.chronicle.activate(
        state.currentTurn,
        army.id,
        group.skill,
        group.bonuses,
      );
    }
  }
}

function takeNewProcs(
  state: BattleState,
): { combatantId: string; skillId: string; skillName: string }[] {
  const entries: { combatantId: string; skillId: string; skillName: string }[] =
    [];
  for (const army of state.armies) {
    if (!army.newProcs?.length) continue;
    for (const proc of army.newProcs)
      entries.push({ combatantId: army.id, ...proc });
    army.newProcs = [];
  }
  return entries;
}

function takeNewDebuffs(
  state: BattleState,
): { combatantId: string; debuff: string }[] {
  const entries: { combatantId: string; debuff: string }[] = [];
  for (const army of state.armies) {
    if (!army.newDebuffs?.length) continue;
    for (const debuff of army.newDebuffs)
      entries.push({ combatantId: army.id, debuff });
    army.newDebuffs = [];
  }
  return entries;
}

function effectiveTroopHealth(
  army: BattleArmy,
  group: BattleTroopGroup,
  now: number,
): number {
  return Math.max(
    1,
    group.health *
      statMultiplier(army, "health", now) *
      statMultiplier(army, troopTypeStat(group.type, "Health"), now),
  );
}

export function applyCasualties(
  army: BattleArmy,
  incomingDamage: number,
  now: number = Date.now(),
): BattleCasualtyResult {
  const incomingHp = Math.max(0, incomingDamage);
  let absorbedHp = 0;
  if (army.shield && incomingDamage > 0) {
    absorbedHp = Math.min(army.shield.amount, incomingDamage);
    army.shield.amount -= absorbedHp;
    incomingDamage -= absorbedHp;
    if (army.shield.amount <= 0) delete army.shield;
  }

  const healthyPoolBefore = sumHealthyTroops(army);

  if (healthyPoolBefore <= 0 || incomingDamage <= 0) {
    return {
      totalHealthyRemaining: healthyPoolBefore,
      totalNewDead: 0,
      totalNewWounded: 0,
      totalDamageTaken: 0,
      incomingHp,
      absorbedHp,
    };
  }

  const frontlineGroups = frontlineTroopGroups(army);
  const frontlinePool = frontlineGroups.reduce(
    (sum, group) => sum + group.healthyCount,
    0,
  );
  let remainingDamage = incomingDamage;
  const lastFrontlineGroup = frontlineGroups[frontlineGroups.length - 1];

  let totalNewDead = 0;
  let totalNewWounded = 0;
  frontlineGroups.forEach((group) => {
    const groupDamage =
      group === lastFrontlineGroup
        ? remainingDamage
        : Math.floor((incomingDamage * group.healthyCount) / frontlinePool);
    remainingDamage -= groupDamage;

    const healthPerTroop = effectiveTroopHealth(army, group, now);
    const pooledDamage = group.damageCarry + groupDamage;
    const bodiesLost = Math.min(
      Math.floor(pooledDamage / healthPerTroop),
      group.healthyCount,
    );
    group.damageCarry =
      bodiesLost >= group.healthyCount
        ? 0
        : pooledDamage - bodiesLost * healthPerTroop;

    const killedInGroup = Math.round(bodiesLost * 0.2);
    const woundedInGroup = bodiesLost - killedInGroup;

    group.healthyCount -= bodiesLost;
    group.woundedCount = (group.woundedCount || 0) + woundedInGroup;

    totalNewDead += killedInGroup;
    totalNewWounded += woundedInGroup;
  });

  const actualTotalKills = totalNewDead + totalNewWounded;
  army.troopsWounded = (army.troopsWounded ?? 0) + totalNewWounded;

  return {
    totalHealthyRemaining: healthyPoolBefore - actualTotalKills,
    totalNewDead,
    totalNewWounded,
    totalDamageTaken: actualTotalKills,
    incomingHp,
    absorbedHp,
  };
}

export function restoreInvulnerableArmy(army: BattleArmy): void {
  for (const group of army.troopGroups) {
    group.healthyCount = group.startingHealthyCount;
    group.woundedCount = group.startingWoundedCount;
    group.damageCarry = 0;
    group.healCarry = 0;
  }
}

export function isPracticeBattle(state: BattleState): boolean {
  return state.armies.some((army) => army.invulnerable);
}

export interface BattleHealResult {
  totalRestored: number;
}

export function applyHealing(
  army: BattleArmy,
  healAmount: number,
  now: number = Date.now(),
): BattleHealResult {
  const woundedGroups = army.troopGroups.filter(
    (group) => group.woundedCount > 0,
  );
  if (woundedGroups.length === 0 || healAmount <= 0) {
    return { totalRestored: 0 };
  }

  const shares = distributeProportionally(
    Math.floor(healAmount),
    woundedGroups.map((group) => group.woundedCount),
  );

  let totalRestored = 0;
  woundedGroups.forEach((group, index) => {
    const healthPerTroop = effectiveTroopHealth(army, group, now);
    const pooledHealing = group.healCarry + (shares[index] ?? 0);
    const restored = Math.min(
      Math.floor(pooledHealing / healthPerTroop),
      group.woundedCount,
    );
    group.healCarry = pooledHealing - restored * healthPerTroop;
    group.woundedCount -= restored;
    group.healthyCount += restored;
    totalRestored += restored;
  });

  return { totalRestored };
}

function distributeProportionally(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);

  const shares = weights.map((weight) =>
    Math.floor((total * weight) / weightSum),
  );
  let remainder = total - shares.reduce((sum, share) => sum + share, 0);

  const orderedIndexes = weights
    .map((weight, index) => ({ weight, index }))
    .sort((first, second) => second.weight - first.weight)
    .map((entry) => entry.index);
  for (const index of orderedIndexes) {
    if (remainder <= 0) break;
    shares[index]! += 1;
    remainder -= 1;
  }
  return shares;
}

function bumpPendingKingdomStats(
  state: BattleState,
  kingdomId: string,
  delta: Partial<KingdomStatsDelta>,
): void {
  const existing = state.pendingKingdomStats.get(kingdomId) ?? {
    kills: 0,
    deaths: 0,
    woundedGiven: 0,
    woundedReceived: 0,
  };
  existing.kills += delta.kills ?? 0;
  existing.deaths += delta.deaths ?? 0;
  existing.woundedGiven += delta.woundedGiven ?? 0;
  existing.woundedReceived += delta.woundedReceived ?? 0;
  state.pendingKingdomStats.set(kingdomId, existing);
}

async function flushKingdomStats(state: BattleState): Promise<void> {
  const writes: Promise<unknown>[] = [];
  for (const [kingdomId, delta] of state.pendingKingdomStats) {
    if (
      delta.kills === 0 &&
      delta.deaths === 0 &&
      delta.woundedGiven === 0 &&
      delta.woundedReceived === 0
    ) {
      continue;
    }
    writes.push(
      db
        .update(kingdomStats)
        .set({
          kills: sql`${kingdomStats.kills} + ${delta.kills}`,
          deaths: sql`${kingdomStats.deaths} + ${delta.deaths}`,
          woundedGiven: sql`${kingdomStats.woundedGiven} + ${delta.woundedGiven}`,
          woundedReceived: sql`${kingdomStats.woundedReceived} + ${delta.woundedReceived}`,
          updatedAt: new Date(),
        })
        .where(eq(kingdomStats.kingdomId, kingdomId)),
    );
  }
  state.pendingKingdomStats.clear();
  await Promise.all(writes);
}

function computeNextTickTime(): Date {
  return new Date(Date.now() + BATTLE_CONFIG.TICK_SECONDS * 1000);
}

export function maxTurnsPerBattle(): number {
  return Math.ceil(
    BATTLE_CONFIG.MAX_BATTLE_SECONDS / BATTLE_CONFIG.TICK_SECONDS,
  );
}

export async function engageMarchWithNpc(input: {
  marchId: string;
  npcId: string;
  chargeFrom?: { x: number; y: number };
}): Promise<string | null> {
  return engage(input.marchId, { npcId: input.npcId }, input.chargeFrom);
}

export async function engageMarchWithMarch(input: {
  attackerMarchId: string;
  defenderMarchId: string;
  chargeFrom?: { x: number; y: number };
}): Promise<string | null> {
  return engage(
    input.attackerMarchId,
    { marchId: input.defenderMarchId },
    input.chargeFrom,
  );
}

const PENDING_BATTLE_ID = "pending";

async function engage(
  attackerMarchId: string,
  target: { marchId?: string; npcId?: string },
  chargeFrom?: { x: number; y: number },
): Promise<string | null> {
  if (battleIdByParticipant.has(attackerMarchId)) {
    console.log(
      `[BattleService] march ${attackerMarchId} already in a battle — ignoring new contact`,
    );
    return null;
  }

  battleIdByParticipant.set(attackerMarchId, PENDING_BATTLE_ID);
  const battleId = await engageReserved(attackerMarchId, target, chargeFrom);
  if (!battleId) battleIdByParticipant.delete(attackerMarchId);
  return battleId;
}

function joinableTarget(
  battleState: BattleState,
  targetParticipantId: string,
  attackerArmy: BattleArmy,
): BattleArmy | null {
  if (activeBattles.get(battleState.battleId) !== battleState) return null;
  const targetArmy = battleState.armies.find(
    (army) => army.id === targetParticipantId,
  );
  if (
    !targetArmy ||
    targetArmy.eliminated ||
    targetArmy.disengaged ||
    !areHostile(attackerArmy, targetArmy)
  ) {
    return null;
  }
  return targetArmy;
}

async function engageReserved(
  attackerMarchId: string,
  target: { marchId?: string; npcId?: string },
  chargeFrom: { x: number; y: number } | undefined,
): Promise<string | null> {
  const attackerArmy = await loadArmyFromMarch(attackerMarchId);
  if (!attackerArmy) return null;

  const targetParticipantId = target.marchId ?? target.npcId!;
  if (chargeFrom)
    attackerArmy.pendingCharge = {
      targetId: targetParticipantId,
      from: chargeFrom,
    };
  const existingBattleId = battleIdByParticipant.get(targetParticipantId);

  if (existingBattleId) {
    const battleState = activeBattles.get(existingBattleId);
    if (!battleState) {
      console.log(
        `[BattleService] target ${targetParticipantId} is in a battle being ` +
          `finalized — ignoring contact`,
      );
      return null;
    }
    if (!joinableTarget(battleState, targetParticipantId, attackerArmy)) {
      return null;
    }

    if (!(await markArmyFighting(attackerArmy, battleState))) return null;
    const targetArmy = joinableTarget(
      battleState,
      targetParticipantId,
      attackerArmy,
    );
    if (!targetArmy) {
      await clearArmyFighting(attackerArmy);
      return null;
    }

    battleState.armies.push(attackerArmy);
    addEngagement(battleState.engagements, attackerArmy.id, targetArmy.id);
    addEngagement(battleState.foughtWith, attackerArmy.id, targetArmy.id);
    battleIdByParticipant.set(attackerArmy.id, battleState.battleId);
    await resyncNpcEngagement(battleState);
    console.log(
      `[BattleService] march ${attackerMarchId} joined battle ` +
        `${battleState.battleId} targeting ${targetArmy.id} ` +
        `(${battleState.armies.length} armies)`,
    );
    return battleState.battleId;
  }

  const targetArmy = target.npcId
    ? await loadArmyFromNpc(target.npcId)
    : await loadArmyFromMarch(target.marchId!);
  if (!targetArmy) return null;

  if (!areHostile(attackerArmy, targetArmy)) return null;
  if (battleIdByParticipant.has(targetParticipantId)) return null;

  battleIdByParticipant.set(targetParticipantId, PENDING_BATTLE_ID);
  const battleState = new BattleState();
  battleState.armies.push(attackerArmy, targetArmy);
  addEngagement(battleState.engagements, attackerArmy.id, targetArmy.id);
  addEngagement(battleState.foughtWith, attackerArmy.id, targetArmy.id);
  const attackerMarked = await markArmyFighting(attackerArmy, battleState);
  const targetMarked =
    attackerMarked && (await markArmyFighting(targetArmy, battleState));
  if (!targetMarked) {
    battleIdByParticipant.delete(targetParticipantId);
    if (attackerMarked) await clearArmyFighting(attackerArmy);
    return null;
  }

  activeBattles.set(battleState.battleId, battleState);
  battleIdByParticipant.set(attackerArmy.id, battleState.battleId);
  battleIdByParticipant.set(targetArmy.id, battleState.battleId);

  console.log(
    `[BattleService] started ${battleState.battleId} — ` +
      `${attackerArmy.id} (hp=${sumHealthyTroops(attackerArmy)}) vs ` +
      `${targetArmy.id} (hp=${sumHealthyTroops(targetArmy)})`,
  );

  scheduleBattleTick(battleState.battleId, new Date());
  return battleState.battleId;
}

export interface SkillCastEvent {
  combatantId: string;
  targetCombatantId?: string;
  skillId: string;
  skillName: string;
  animationKey: string | null;
}

export interface TurnDamageLedger {
  casualties: Map<string, BattleCasualtyResult>;
  damageCredit: Map<string, number>;
  bodiesLostByEdge: Map<string, number>;
  hits: Map<string, BattleDamageHit[]>;
  troopsChanged: Set<string>;
  triggeredRage: Map<string, number>;
  healed: Set<string>;
  rageDrained: Set<string>;
  heals: Map<string, number[]>;
}

export function newTurnDamageLedger(): TurnDamageLedger {
  return {
    casualties: new Map(),
    damageCredit: new Map(),
    bodiesLostByEdge: new Map(),
    hits: new Map(),
    troopsChanged: new Set(),
    triggeredRage: new Map(),
    healed: new Set(),
    rageDrained: new Set(),
    heals: new Map(),
  };
}

function mergeCasualties(
  casualties: Map<string, BattleCasualtyResult>,
  armyId: string,
  result: BattleCasualtyResult,
): void {
  const existing = casualties.get(armyId);
  if (!existing) {
    casualties.set(armyId, { ...result });
    return;
  }
  existing.totalNewDead += result.totalNewDead;
  existing.totalNewWounded += result.totalNewWounded;
  existing.totalDamageTaken += result.totalDamageTaken;
  existing.incomingHp += result.incomingHp;
  existing.absorbedHp += result.absorbedHp;
  existing.totalHealthyRemaining = result.totalHealthyRemaining;
}

function absorbOutcome(result: BattleCasualtyResult): boolean {
  return result.absorbedHp > 0 && result.absorbedHp >= result.incomingHp;
}

function pushHit(
  ledger: TurnDamageLedger,
  defender: BattleArmy,
  hit: BattleDamageHit,
): void {
  const hits = ledger.hits.get(defender.id) ?? [];
  hits.push(hit);
  ledger.hits.set(defender.id, hits);
}

function creditDamage(
  state: BattleState,
  ledger: TurnDamageLedger,
  attacker: BattleArmy,
  defender: BattleArmy,
  result: BattleCasualtyResult,
  damageType: BattleDamageType,
  isCrit: boolean,
  dot?: DamageOverTime,
  source?: ChronicleSkill,
): void {
  state.chronicle.damage(state.currentTurn, attacker.id, defender.id, {
    skill: source ?? null,
    damageType,
    dot: dot ?? null,
    damage: result.incomingHp - result.absorbedHp,
    absorbed: result.absorbedHp,
    killed: result.totalNewDead,
    wounded: result.totalNewWounded,
    remaining: result.totalHealthyRemaining,
    crits: isCrit ? 1 : 0,
  });
  if (result.totalDamageTaken <= 0) {
    if (result.incomingHp > 0) {
      pushHit(ledger, defender, {
        amount: 0,
        hp: Math.round(result.incomingHp),
        type: damageType,
        isCrit,
        ...(source && !dot ? { skill: true } : {}),
        ...(dot ? { dot } : {}),
        ...(absorbOutcome(result) ? { outcome: "absorb" as const } : {}),
      });
    }
    return;
  }
  defender.troopsDirty = true;
  ledger.troopsChanged.add(defender.id);
  const scores = !defender.invulnerable;

  mergeCasualties(ledger.casualties, defender.id, result);
  ledger.damageCredit.set(
    attacker.id,
    (ledger.damageCredit.get(attacker.id) ?? 0) + result.totalDamageTaken,
  );
  state.recordDamageDealt(attacker.id, defender.id, result.totalDamageTaken);

  const pairEdgeKey = edgeKey(attacker.id, defender.id);
  ledger.bodiesLostByEdge.set(
    pairEdgeKey,
    (ledger.bodiesLostByEdge.get(pairEdgeKey) ?? 0) + result.totalDamageTaken,
  );

  const hits = ledger.hits.get(defender.id) ?? [];
  const hit: BattleDamageHit = {
    amount: result.totalDamageTaken,
    hp: Math.round(result.incomingHp),
    type: damageType,
    isCrit,
  };
  if (source && !dot) hit.skill = true;
  if (dot) hit.dot = dot;
  if (absorbOutcome(result)) hit.outcome = "absorb";
  hits.push(hit);
  ledger.hits.set(defender.id, hits);

  if (!scores) return;

  attacker.killsDealt += result.totalNewDead;
  attacker.woundedDealt += result.totalNewWounded;

  if (attacker.kingdomId && defender.kingdomId) {
    bumpPendingKingdomStats(state, attacker.kingdomId, {
      kills: result.totalNewDead,
      woundedGiven: result.totalNewWounded,
    });
    bumpPendingKingdomStats(state, defender.kingdomId, {
      deaths: result.totalNewDead,
      woundedReceived: result.totalNewWounded,
    });
  }
}

function isControlStatus(status: EffectStatus): status is ControlStatus {
  return status !== "bleed" && status !== "poison" && status !== "burn";
}

function pickCastTarget(
  state: BattleState,
  caster: BattleArmy,
  armyById: Map<string, BattleArmy>,
): BattleArmy | null {
  const opponentIds = state.engagements.get(caster.id);
  if (!opponentIds) return null;

  let best: BattleArmy | null = null;
  for (const opponentId of opponentIds) {
    const opponent = armyById.get(opponentId);
    if (!opponent || !areHostile(caster, opponent)) continue;
    if (!best || sumHealthyTroops(opponent) > sumHealthyTroops(best)) {
      best = opponent;
    }
  }
  return best;
}

function applyCastEffects(
  state: BattleState,
  ledger: TurnDamageLedger,
  caster: BattleArmy,
  target: BattleArmy | null,
  skill: EquippedSkill,
  now: number,
  random: RandomSource,
  trigger?: EffectTrigger,
): void {
  const enemy = skill.targetType === "self" ? null : target;
  const trace = (line: string) =>
    battleTrace(state.battleId, state.currentTurn, `  ${line}`);
  const formula = (value: ValueFormula | null) =>
    describeFormula(value, skill.level, skill.attributes);
  let flankAnnounced = false;

  for (const effect of skill.effects) {
    const gateMet = trigger
      ? effect.triggers.includes(trigger) &&
        standingConditionsMet(caster, skill, effect)
      : conditionsMet(caster, skill, effect);
    if (!gateMet) continue;
    if (
      effect.requiresStatuses.length > 0 &&
      !(enemy && hasAllStatuses(enemy, effect.requiresStatuses, now))
    ) {
      continue;
    }
    if (effect.requiresFlank) {
      if (!enemy || !strikesFromFlank(state, caster, enemy)) continue;
      if (!flankAnnounced) {
        flankAnnounced = true;
        state.chronicle.flank(state.currentTurn, caster.id, skill, enemy.id);
        trace(`flank strike on ${armyLabel(enemy)}`);
      }
    }

    switch (effect.kind) {
      case "damage": {
        if (!enemy) break;
        const casterRolls = effectiveRolls(caster, now);
        const guaranteed =
          (caster.guaranteedCritUntil?.[skill.skillId] ?? 0) > now;
        let isCrit = guaranteed || random() < casterRolls.critChance;
        const attributeMultiplier = attributeDamageMultiplier(
          caster,
          effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE,
        );
        const skillDamageMultiplier = statMultiplier(
          caster,
          "skillDamage",
          now,
        );
        const chargeDamageMultiplier =
          trigger === "on_charge"
            ? statMultiplier(caster, "chargeDamage", now)
            : 1;
        const base =
          resolveAmount(skill, effect.amount) *
          attributeMultiplier *
          skillDamageMultiplier *
          chargeDamageMultiplier;
        const critDot = isCrit ? critToDotOf(caster) : null;
        if (critDot) {
          addDotStack(
            enemy,
            {
              flavor: critDot.flavor,
              sourceArmyId: caster.id,
              skillId: critDot.skill.skillId,
              total: base * (casterRolls.critDamage - 1),
              tickSeconds: BATTLE_CONFIG.DOT_DEFAULT_TICK_SECONDS,
              durationSeconds: critDot.durationSeconds,
            },
            now,
          );
          state.chronicle.status(
            state.currentTurn,
            caster.id,
            critDot.skill,
            enemy.id,
            critDot.flavor,
            critDot.durationSeconds,
          );
          isCrit = false;
        }
        const damageTakenMultiplier = statMultiplier(enemy, "damageTaken", now);
        const variance = rollDamageVariance(DAMAGE_VARIANCE.skill, random);
        const amount =
          base *
          (isCrit ? casterRolls.critDamage : 1) *
          damageTakenMultiplier *
          variance;
        const result = applyCasualties(enemy, Math.floor(amount), now);
        if (battleTraceEnabled()) {
          trace(
            `damage ${formula(effect.amount)}${guaranteed ? " guaranteedCrit" : ""} crit=${isCrit ? `yes ×${num(casterRolls.critDamage)}` : `no (${pct(casterRolls.critChance)})`}${critDot ? " (crit owed as dot)" : ""} dmgTaken=×${num(damageTakenMultiplier)} attr=×${num(attributeMultiplier)} skillDmg=×${num(skillDamageMultiplier)} chargeDmg=×${num(chargeDamageMultiplier)} variance=×${num(variance, 3)} → ${Math.floor(amount)} ${effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE}: dead=${result.totalNewDead} wounded=${result.totalNewWounded} healthy=${result.totalHealthyRemaining}`,
          );
        }
        creditDamage(
          state,
          ledger,
          caster,
          enemy,
          result,
          effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE,
          isCrit,
          undefined,
          skill,
        );
        break;
      }

      case "heal": {
        const base = resolveAmount(skill, effect.amount);
        for (const army of bearerAndAllies(
          state,
          caster,
          supportAllyCount(skill, 0),
        )) {
          const healingMultiplier = statMultiplier(
            army,
            "healingReceived",
            now,
          );
          const amount = base * healingMultiplier;
          const restored = applyHealing(army, amount, now).totalRestored;
          recordHeal(ledger, army, restored);
          state.chronicle.heal(
            state.currentTurn,
            caster.id,
            army.id,
            skill,
            restored,
            sumHealthyTroops(army),
          );
          if (battleTraceEnabled()) {
            trace(
              `heal ${formula(effect.amount)} ×received(${num(healingMultiplier)}) = ${num(amount)} → restored ${restored} on ${armyLabel(army)}`,
            );
          }
        }
        break;
      }

      case "stat_buff":
      case "stat_debuff": {
        if (!effect.stat) break;
        const durationSeconds = resolveAmount(skill, effect.duration);
        if (durationSeconds <= 0) break;
        const subjects =
          effect.kind === "stat_buff"
            ? bearerAndAllies(state, caster, supportAllyCount(skill, 0))
            : [enemy ?? caster];
        for (const subject of subjects) {
          addModifier(
            subject,
            effect.stat,
            signedAmount(skill, effect),
            durationSeconds,
            skill.skillId,
            now,
            { harmful: effect.kind === "stat_debuff", skillLevel: skill.level },
          );
          state.chronicle.stat(
            state.currentTurn,
            caster.id,
            skill,
            subject.id,
            effect.stat,
            signedAmount(skill, effect),
            durationSeconds,
          );
          if (effect.stat === "marchSpeed") {
            addTimedSpeed(
              subject.id,
              signedAmount(skill, effect),
              now + durationSeconds * 1000,
              `${skill.skillId}:${effect.kind}`,
            );
            refreshSpeedState(subject, now);
          }
        }
        if (battleTraceEnabled()) {
          const signed = signedAmount(skill, effect);
          trace(
            `${effect.kind} ${effect.stat} ${signed >= 0 ? "+" : ""}${num(signed)}% ${formula(effect.amount)} for ${num(durationSeconds)}s on ${subjects.map(armyLabel).join(",")}`,
          );
        }
        break;
      }

      case "stat_convert": {
        if (!effect.stat || !effect.fromStat) break;
        const durationSeconds = resolveAmount(skill, effect.duration);
        if (durationSeconds <= 0) break;
        const before = statPercent(caster, effect.stat, now);
        addConversion(caster, {
          stat: effect.stat,
          fromStat: effect.fromStat,
          share: resolveAmount(skill, effect.amount) / 100,
          expiresAt: now + durationSeconds * 1000,
          skillId: skill.skillId,
        });
        const gained = statPercent(caster, effect.stat, now) - before;
        state.chronicle.stat(
          state.currentTurn,
          caster.id,
          skill,
          caster.id,
          effect.stat,
          gained,
          durationSeconds,
        );
        trace(
          `stat_convert ${effect.fromStat}→${effect.stat} ${formula(effect.amount)} = +${num(gained)}% for ${num(durationSeconds)}s`,
        );
        break;
      }

      case "rage_drain": {
        if (!enemy) break;
        const amount = Math.min(
          enemy.rage,
          resolveAmount(skill, effect.amount),
        );
        if (amount <= 0) break;
        enemy.rage -= amount;
        ledger.rageDrained.add(enemy.id);
        state.chronicle.rageDrain(
          state.currentTurn,
          caster.id,
          skill,
          enemy.id,
          amount,
        );
        trace(`rage -${num(amount)} from ${armyLabel(enemy)}`);
        break;
      }

      case "cleanse": {
        const count = resolveAmount(skill, effect.amount);
        for (const army of bearerAndAllies(
          state,
          caster,
          supportAllyCount(skill, 0),
        )) {
          state.chronicle.cleanse(
            state.currentTurn,
            caster.id,
            skill,
            army.id,
            cleanseArmy(army, count, now, effect.status),
          );
          trace(
            `cleanse ${num(count)}${effect.status ? ` ${effect.status}` : ""} on ${armyLabel(army)}`,
          );
        }
        break;
      }

      case "rage": {
        const amount = resolveAmount(skill, effect.amount);
        if (amount <= 0) break;
        for (const army of bearerAndAllies(
          state,
          caster,
          supportAllyCount(skill, 0),
        )) {
          ledger.triggeredRage.set(
            army.id,
            (ledger.triggeredRage.get(army.id) ?? 0) + amount,
          );
          state.chronicle.rage(
            state.currentTurn,
            caster.id,
            skill,
            army.id,
            amount,
          );
          trace(
            `rage +${num(amount)} ${formula(effect.amount)} to ${armyLabel(army)}`,
          );
        }
        break;
      }

      case "shield": {
        const amount = resolveAmount(skill, effect.amount);
        if (amount <= 0) break;
        const durationSeconds = resolveAmount(skill, effect.duration);
        const expiresAt =
          durationSeconds > 0 ? now + durationSeconds * 1000 : Infinity;
        caster.shield = {
          amount: (caster.shield?.amount ?? 0) + amount,
          expiresAt: Math.max(caster.shield?.expiresAt ?? 0, expiresAt),
        };
        state.chronicle.shield(
          state.currentTurn,
          caster.id,
          skill,
          caster.id,
          amount,
        );
        trace(
          `shield +${num(amount)} ${formula(effect.amount)} (${durationSeconds > 0 ? `${num(durationSeconds)}s` : "until spent"}) total=${num(caster.shield.amount)}`,
        );
        break;
      }

      case "dot": {
        if (!enemy || !effect.status || isControlStatus(effect.status)) break;
        const chancePercent = effect.chance
          ? resolveAmount(skill, effect.chance)
          : 100;
        const chanceRoll = random() * 100;
        if (chanceRoll >= chancePercent) {
          trace(
            `dot ${effect.status} missed: roll ${num(chanceRoll)} ≥ ${num(chancePercent)}% ${formula(effect.chance)}`,
          );
          break;
        }
        const applied = applyDotEffect(enemy, caster, skill, effect, 0, now);
        if (applied)
          state.chronicle.status(
            state.currentTurn,
            caster.id,
            skill,
            enemy.id,
            effect.status,
            applied.durationSeconds,
          );
        if (applied && battleTraceEnabled()) {
          trace(
            `dot ${effect.status} on ${armyLabel(enemy)}: ${formula(effect.amount)}/tick × ${applied.ticks} ticks (every ${num(applied.tickSeconds)}s for ${num(applied.durationSeconds)}s) total=${num(applied.total)} chance=${num(chancePercent)}% roll=${num(chanceRoll)}`,
          );
        }
        break;
      }

      case "dot_advance": {
        if (!enemy?.dots || enemy.dots.length === 0) break;
        const advanceMs = resolveAmount(skill, effect.duration) * 1000;
        if (advanceMs <= 0) break;

        let pulled = 0;
        for (const stack of enemy.dots) {
          if (effect.status && stack.flavor !== effect.status) continue;
          if (effect.scope === "army" && stack.sourceArmyId !== caster.id)
            continue;
          if (effect.scope === "skill" && stack.skillId !== skill.skillId)
            continue;
          const remainingMs = Math.max(stack.tickMs, stack.expiresAt - now);
          const share = stack.remaining * Math.min(1, advanceMs / remainingMs);
          stack.remaining -= share;
          pulled += share;
        }
        enemy.dots = enemy.dots.filter((stack) => stack.remaining >= 1);
        trace(
          `dot_advance pulled ${num(pulled)} from the next ${num(advanceMs / 1000)}s of dots on ${armyLabel(enemy)}`,
        );
        if (pulled <= 0) break;

        creditDamage(
          state,
          ledger,
          caster,
          enemy,
          applyCasualties(
            enemy,
            Math.floor(pulled * statMultiplier(enemy, "damageTaken", now)),
            now,
          ),
          effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE,
          false,
          undefined,
          skill,
        );
        break;
      }

      case "control": {
        if (!enemy || !effect.status || !isControlStatus(effect.status)) break;
        const durationSeconds = resolveAmount(skill, effect.duration);
        if (durationSeconds <= 0) break;
        applyStatus(
          enemy,
          effect.status,
          durationSeconds,
          effect.amount ? resolveAmount(skill, effect.amount) : undefined,
          now,
        );
        state.chronicle.status(
          state.currentTurn,
          caster.id,
          skill,
          enemy.id,
          effect.status,
          durationSeconds,
        );
        break;
      }

      default:
        break;
    }
  }
}

interface AppliedDot {
  total: number;
  ticks: number;
  tickSeconds: number;
  durationSeconds: number;
}

function applyDotEffect(
  victim: BattleArmy,
  source: BattleArmy,
  skill: EquippedSkill,
  effect: SkillEffect,
  eventAmount: number,
  now: number,
): AppliedDot | null {
  const flavor = effect.status as DamageOverTime | null;
  if (!flavor || isControlStatus(flavor)) return null;
  const rule = DOT_FLAVORS[flavor];
  const tickSeconds = effect.tick
    ? resolveAmount(skill, effect.tick)
    : rule.tickSeconds;
  const durationSeconds = resolveAmount(skill, effect.duration);
  if (tickSeconds <= 0 || durationSeconds <= 0) return null;
  const ticks = Math.max(1, Math.floor(durationSeconds / tickSeconds));
  const total = effect.fromAmount
    ? (eventAmount * resolveAmount(skill, effect.fromAmount)) / 100
    : resolveAmount(skill, effect.amount) * ticks;
  if (total <= 0) return null;
  addDotStack(
    victim,
    {
      flavor,
      sourceArmyId: source.id,
      skillId: skill.skillId,
      total,
      tickSeconds,
      durationSeconds,
      damageType: effect.damageType,
    },
    now,
  );
  return { total, ticks, tickSeconds, durationSeconds };
}

function critToDotOf(army: BattleArmy): {
  skill: EquippedSkill;
  flavor: DamageOverTime;
  durationSeconds: number;
} | null {
  for (const skill of army.skills) {
    for (const effect of skill.effects) {
      if (effect.kind !== "crit_to_dot") continue;
      const durationSeconds = resolveAmount(skill, effect.duration);
      if (durationSeconds <= 0) continue;
      const flavor = (effect.status as DamageOverTime | null) ?? "bleed";
      return { skill, flavor, durationSeconds };
    }
  }
  return null;
}

export function addDotStack(
  army: BattleArmy,
  input: {
    flavor: DamageOverTime;
    sourceArmyId: string;
    skillId: string;
    total: number;
    tickSeconds: number;
    durationSeconds: number;
    damageType?: BattleDamageType | null;
  },
  now: number,
): void {
  if (
    input.total <= 0 ||
    input.tickSeconds <= 0 ||
    input.durationSeconds <= 0
  ) {
    return;
  }
  const tickMs = input.tickSeconds * 1000;
  const expiresAt = now + input.durationSeconds * 1000;
  army.dots ??= [];

  const ownStacks = army.dots.filter(
    (stack) =>
      stack.sourceArmyId === input.sourceArmyId &&
      stack.skillId === input.skillId &&
      stack.flavor === input.flavor,
  );
  const latest = ownStacks[ownStacks.length - 1];
  const perSourceCap = DOT_FLAVORS[input.flavor].maxStacksPerSource;
  const sourceFull = perSourceCap > 0 && ownStacks.length >= perSourceCap;
  const armyFull = army.dots.length >= BATTLE_CONFIG.MAX_DOT_STACKS_PER_ARMY;

  if (!army.dots.some((stack) => stack.flavor === input.flavor))
    noteDebuff(army, input.flavor, now);
  if (latest && (sourceFull || armyFull)) {
    latest.remaining += input.total;
    latest.expiresAt = Math.max(latest.expiresAt, expiresAt);
    return;
  }
  if (armyFull) army.dots.shift();

  army.dots.push({
    flavor: input.flavor,
    sourceArmyId: input.sourceArmyId,
    skillId: input.skillId,
    damageType: input.damageType ?? DOT_FLAVORS[input.flavor].damageType,
    remaining: input.total,
    tickMs,
    nextTickAt: Math.min(now + tickMs, expiresAt),
    expiresAt,
  });
}

export function tickDots(
  state: BattleState,
  ledger: TurnDamageLedger,
  now: number,
): void {
  const armyById = new Map(state.armies.map((army) => [army.id, army]));

  for (const victim of state.armies) {
    if (!victim.dots || victim.dots.length === 0) continue;
    if (victim.eliminated) {
      victim.dots = [];
      continue;
    }

    for (const stack of victim.dots) {
      while (
        stack.remaining > 0 &&
        stack.nextTickAt <= now &&
        stack.nextTickAt <= stack.expiresAt
      ) {
        const ticksLeft =
          Math.floor((stack.expiresAt - stack.nextTickAt) / stack.tickMs) + 1;
        const share =
          ticksLeft <= 1 ? stack.remaining : stack.remaining / ticksLeft;
        stack.remaining -= share;
        stack.nextTickAt += stack.tickMs;

        const source = armyById.get(stack.sourceArmyId);
        const amount = Math.floor(
          share *
            statMultiplier(victim, "damageTaken", now) *
            (source ? attributeDamageMultiplier(source, stack.damageType) : 1),
        );
        const result = applyCasualties(victim, amount, now);
        if (battleTraceEnabled()) {
          battleTrace(
            state.battleId,
            state.currentTurn,
            `dot ${stack.flavor} on ${armyLabel(victim)} from ${stack.sourceArmyId.slice(0, 8)}: ${amount} (left ${num(stack.remaining)}) dead=${result.totalNewDead} wounded=${result.totalNewWounded}`,
          );
        }
        if (source) {
          creditDamage(
            state,
            ledger,
            source,
            victim,
            result,
            stack.damageType,
            false,
            stack.flavor,
          );
          if (amount > 0) {
            dispatchTrigger(
              state,
              ledger,
              source,
              "on_dot_damage",
              victim,
              armyById,
              now,
              {
                status: stack.flavor,
                amount,
              },
            );
          }
        } else if (result.totalDamageTaken > 0) {
          mergeCasualties(ledger.casualties, victim.id, result);
          victim.troopsDirty = true;
          ledger.troopsChanged.add(victim.id);
        }
      }
    }

    victim.dots = victim.dots.filter(
      (stack) => stack.remaining >= 1 && stack.nextTickAt <= stack.expiresAt,
    );
  }
}

export function applyDeferredDots(
  state: BattleState,
  pairs: PairDamage[],
  now: number,
): void {
  const armyById = new Map(state.armies.map((army) => [army.id, army]));
  for (const pair of pairs) {
    if (!pair.deferredDot) continue;
    const victim = armyById.get(pair.toArmyId);
    if (!victim || victim.eliminated) continue;
    addDotStack(
      victim,
      {
        flavor: pair.deferredDot.flavor,
        sourceArmyId: pair.fromArmyId,
        skillId: pair.deferredDot.skillId,
        total: pair.deferredDot.amount,
        tickSeconds: BATTLE_CONFIG.DOT_DEFAULT_TICK_SECONDS,
        durationSeconds: pair.deferredDot.durationSeconds,
      },
      now,
    );
    const dotSkill = armyById
      .get(pair.fromArmyId)
      ?.skills.find((skill) => skill.skillId === pair.deferredDot!.skillId);
    if (dotSkill)
      state.chronicle.status(
        state.currentTurn,
        pair.fromArmyId,
        dotSkill,
        victim.id,
        pair.deferredDot.flavor,
        pair.deferredDot.durationSeconds,
      );
  }
}

function recordHeal(
  ledger: TurnDamageLedger,
  army: BattleArmy,
  restored: number,
): void {
  if (restored <= 0) return;
  army.troopsHealed = (army.troopsHealed ?? 0) + restored;
  army.troopsDirty = true;
  ledger.troopsChanged.add(army.id);
  ledger.healed.add(army.id);
  const heals = ledger.heals.get(army.id) ?? [];
  heals.push(restored);
  ledger.heals.set(army.id, heals);
}

function supportAllyCount(skill: EquippedSkill, fallback: number): number {
  const range = skill.effects.find((effect) => effect.kind === "range");
  if (!range?.targets) return fallback;
  return Math.max(0, Math.round(resolveAmount(skill, range.targets)));
}

function bearerAndAllies(
  state: BattleState,
  bearer: BattleArmy,
  count: number,
): BattleArmy[] {
  if (count <= 0) return [bearer];
  const allies = state.armies
    .filter(
      (army) =>
        army !== bearer &&
        !army.eliminated &&
        !army.disengaged &&
        !areHostile(bearer, army),
    )
    .sort((a, b) => healthFraction(a) - healthFraction(b))
    .slice(0, count);
  return [bearer, ...allies];
}

const CLEANSABLE_STATUSES: ReadonlySet<string> = new Set([
  "stun",
  "root",
  "slow",
  "silence",
  "disarm",
  "taunt",
  "fear",
]);

export function cleanseArmy(
  army: BattleArmy,
  count: number,
  now: number,
  only: EffectStatus | null = null,
): number {
  let left = Math.floor(count);
  if (left <= 0) return 0;

  const matches = (status: string) => !only || status === only;

  for (const entry of [...army.statuses]) {
    if (left <= 0) break;
    if (entry.expiresAt <= now) continue;
    if (!CLEANSABLE_STATUSES.has(entry.status) || !matches(entry.status)) {
      continue;
    }
    army.statuses.splice(army.statuses.indexOf(entry), 1);
    left -= 1;
  }

  for (const stack of [...(army.dots ?? [])]) {
    if (left <= 0) break;
    if (!matches(stack.flavor)) continue;
    army.dots!.splice(army.dots!.indexOf(stack), 1);
    left -= 1;
  }

  if (!only) {
    for (const modifier of [...army.modifiers]) {
      if (left <= 0) break;
      if (!modifier.harmful || modifier.expiresAt <= now) continue;
      army.modifiers.splice(army.modifiers.indexOf(modifier), 1);
      left -= 1;
    }
  }

  return Math.floor(count) - left;
}

function leechRecipient(
  state: BattleState,
  bearer: BattleArmy,
  effect: SkillEffect,
): BattleArmy {
  if (effect.healPriority !== "allies") return bearer;

  let best: BattleArmy | null = null;
  let bestFraction = Infinity;
  for (const army of state.armies) {
    if (army === bearer || army.eliminated || army.disengaged) continue;
    if (areHostile(bearer, army)) continue;
    const wounded = army.troopGroups.reduce(
      (sum, group) => sum + group.woundedCount,
      0,
    );
    if (wounded <= 0) continue;
    const fraction = healthFraction(army);
    if (fraction < bestFraction) {
      best = army;
      bestFraction = fraction;
    }
  }
  return best ?? bearer;
}

function triggerVictims(
  state: BattleState,
  bearer: BattleArmy,
  first: BattleArmy | null,
  armyById: Map<string, BattleArmy>,
  count: number,
  exclude: BattleArmy | null = null,
): BattleArmy[] {
  const others = [...(state.engagements.get(bearer.id) ?? [])]
    .map((id) => armyById.get(id))
    .filter(
      (army): army is BattleArmy =>
        !!army &&
        army !== first &&
        army !== exclude &&
        !army.eliminated &&
        areHostile(bearer, army),
    )
    .sort((a, b) => sumHealthyTroops(b) - sumHealthyTroops(a));
  return (first ? [first, ...others] : others).slice(0, count);
}

interface TriggerEvent {
  status?: EffectStatus;
  amount?: number;
}

function applyTriggeredEffect(
  state: BattleState,
  ledger: TurnDamageLedger,
  bearer: BattleArmy,
  other: BattleArmy | null,
  skill: EquippedSkill,
  effect: SkillEffect,
  armyById: Map<string, BattleArmy>,
  now: number,
  event: TriggerEvent = {},
  random: RandomSource = Math.random,
): void {
  if (battleTraceEnabled()) {
    battleTrace(
      state.battleId,
      state.currentTurn,
      `  trigger [${effect.triggers.join(",")}] "${skill.name}" ${effect.kind}${effect.stat ? ` ${effect.stat}` : ""} ${formulaTextFor(skill, effect)} for ${armyLabel(bearer)}${other ? ` vs ${armyLabel(other)}` : ""}${event.amount !== undefined ? ` event=${num(event.amount)}` : ""}${event.status ? ` ${event.status}` : ""}`,
    );
  }
  switch (effect.kind) {
    case "cleave": {
      if (!event.amount || !other) break;
      const count = Math.round(resolveAmount(skill, effect.targets));
      if (count <= 0) break;
      const share = resolveAmount(skill, effect.amount) / 100;
      for (const victim of triggerVictims(
        state,
        bearer,
        null,
        armyById,
        count,
        other,
      )) {
        creditDamage(
          state,
          ledger,
          bearer,
          victim,
          applyCasualties(
            victim,
            Math.floor(
              event.amount * share * statMultiplier(victim, "damageTaken", now),
            ),
            now,
          ),
          effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE,
          false,
          undefined,
          skill,
        );
      }
      break;
    }

    case "heal": {
      const allies =
        effect.healPriority === "allies" ? supportAllyCount(skill, 1) : 0;
      const base = resolveAmount(skill, effect.amount);
      if (base <= 0) break;
      for (const army of bearerAndAllies(state, bearer, allies)) {
        const amount = base * statMultiplier(army, "healingReceived", now);
        const restored = applyHealing(army, amount, now).totalRestored;
        recordHeal(ledger, army, restored);
        state.chronicle.heal(
          state.currentTurn,
          bearer.id,
          army.id,
          skill,
          restored,
          sumHealthyTroops(army),
        );
      }
      break;
    }

    case "cleanse": {
      const count = resolveAmount(skill, effect.amount);
      for (const army of bearerAndAllies(
        state,
        bearer,
        supportAllyCount(skill, 0),
      )) {
        state.chronicle.cleanse(
          state.currentTurn,
          bearer.id,
          skill,
          army.id,
          cleanseArmy(army, count, now, effect.status),
        );
      }
      break;
    }

    case "leech": {
      if (!event.amount) break;
      const recipient = leechRecipient(state, bearer, effect);
      const amount =
        ((event.amount * resolveAmount(skill, effect.amount)) / 100) *
        statMultiplier(recipient, "healingReceived", now);
      const restored = applyHealing(recipient, amount, now).totalRestored;
      recordHeal(ledger, recipient, restored);
      state.chronicle.heal(
        state.currentTurn,
        bearer.id,
        recipient.id,
        skill,
        restored,
        sumHealthyTroops(recipient),
      );
      break;
    }

    case "stat_buff":
    case "stat_debuff": {
      if (!effect.stat) break;
      const durationSeconds = resolveAmount(skill, effect.duration);
      if (durationSeconds <= 0) break;
      const subjects =
        effect.kind === "stat_buff"
          ? bearerAndAllies(state, bearer, supportAllyCount(skill, 0))
          : other
            ? [other]
            : [];
      for (const subject of subjects) {
        addModifier(
          subject,
          effect.stat,
          signedAmount(skill, effect),
          durationSeconds,
          skill.skillId,
          now,
          { harmful: effect.kind === "stat_debuff", skillLevel: skill.level },
        );
        state.chronicle.stat(
          state.currentTurn,
          bearer.id,
          skill,
          subject.id,
          effect.stat,
          signedAmount(skill, effect),
          durationSeconds,
        );
      }
      break;
    }

    case "damage": {
      const count = Math.max(
        1,
        Math.round(resolveAmount(skill, effect.targets)),
      );
      for (const victim of triggerVictims(
        state,
        bearer,
        other,
        armyById,
        count,
      )) {
        const amount =
          resolveAmount(skill, effect.amount) *
          statMultiplier(bearer, "skillDamage", now) *
          statMultiplier(victim, "damageTaken", now);
        creditDamage(
          state,
          ledger,
          bearer,
          victim,
          applyCasualties(victim, Math.floor(amount), now),
          effect.damageType ?? DEFAULT_SKILL_DAMAGE_TYPE,
          false,
          undefined,
          skill,
        );
      }
      break;
    }

    case "rage": {
      const amount = resolveAmount(skill, effect.amount);
      if (amount <= 0) break;
      ledger.triggeredRage.set(
        bearer.id,
        (ledger.triggeredRage.get(bearer.id) ?? 0) + amount,
      );
      state.chronicle.rage(
        state.currentTurn,
        bearer.id,
        skill,
        bearer.id,
        amount,
      );
      break;
    }

    case "dot": {
      if (!other) break;
      const chancePercent = effect.chance
        ? resolveAmount(skill, effect.chance)
        : 100;
      if (chancePercent < 100 && random() * 100 >= chancePercent) break;
      const applied = applyDotEffect(
        other,
        bearer,
        skill,
        effect,
        event.amount ?? 0,
        now,
      );
      if (applied) {
        noteSkillProc(bearer, skill, now);
        state.chronicle.status(
          state.currentTurn,
          bearer.id,
          skill,
          other.id,
          effect.status!,
          applied.durationSeconds,
        );
      }
      if (applied && battleTraceEnabled()) {
        battleTrace(
          state.battleId,
          state.currentTurn,
          `  dot ${effect.status} on ${armyLabel(other)} from "${skill.name}": total=${num(applied.total)} over ${num(applied.durationSeconds)}s (${applied.ticks} ticks)`,
        );
      }
      break;
    }

    case "guaranteed_crit": {
      const durationSeconds = resolveAmount(skill, effect.duration);
      if (durationSeconds <= 0) break;
      bearer.guaranteedCritUntil ??= {};
      bearer.guaranteedCritUntil[skill.skillId] = Math.max(
        bearer.guaranteedCritUntil[skill.skillId] ?? 0,
        now + durationSeconds * 1000,
      );
      state.chronicle.critWindow(
        state.currentTurn,
        bearer.id,
        skill,
        durationSeconds,
      );
      break;
    }

    default:
      break;
  }
}

function dispatchTrigger(
  state: BattleState,
  ledger: TurnDamageLedger,
  bearer: BattleArmy,
  trigger: EffectTrigger,
  other: BattleArmy | null,
  armyById: Map<string, BattleArmy>,
  now: number,
  event: TriggerEvent = {},
  random: RandomSource = Math.random,
): void {
  if (bearer.eliminated || bearer.disengaged) return;

  for (const skill of bearer.skills) {
    for (const effect of skill.effects) {
      if (!effect.triggers.includes(trigger)) continue;
      if (!standingConditionsMet(bearer, skill, effect)) continue;
      if (effect.requiresStatuses.length > 0) {
        const open =
          trigger === "on_dot_damage"
            ? effect.requiresStatuses.every((status) => status === event.status)
            : !!other && hasAllStatuses(other, effect.requiresStatuses, now);
        if (!open) continue;
      }
      applyTriggeredEffect(
        state,
        ledger,
        bearer,
        other,
        skill,
        effect,
        armyById,
        now,
        event,
        random,
      );
    }
  }
}

export function fireCombatTriggers(
  state: BattleState,
  ledger: TurnDamageLedger,
  pairs: PairDamage[],
  now: number,
  random: RandomSource = Math.random,
): void {
  const armyById = new Map(state.armies.map((army) => [army.id, army]));

  const mainPairByAttacker = new Map<string, PairDamage>();
  for (const pair of pairs) {
    const current = mainPairByAttacker.get(pair.fromArmyId);
    if (!current || pair.damage > current.damage) {
      mainPairByAttacker.set(pair.fromArmyId, pair);
    }
  }

  for (const pair of mainPairByAttacker.values()) {
    const attacker = armyById.get(pair.fromArmyId);
    const target = armyById.get(pair.toArmyId);
    if (!attacker || !target) continue;

    for (const swing of pair.swings) {
      dispatchTrigger(
        state,
        ledger,
        attacker,
        "on_attack",
        target,
        armyById,
        now,
        {
          amount: swing.damage,
        },
        random,
      );
      if (swing.isCrit) {
        dispatchTrigger(
          state,
          ledger,
          attacker,
          "on_crit",
          target,
          armyById,
          now,
          { amount: swing.damage },
          random,
        );
      }
    }
  }

  for (const pair of pairs) {
    const attacker = armyById.get(pair.fromArmyId);
    const defender = armyById.get(pair.toArmyId);
    if (!attacker || !defender) continue;

    for (const swing of pair.swings) {
      if (swing.evaded) {
        dispatchTrigger(
          state,
          ledger,
          defender,
          "on_evade",
          attacker,
          armyById,
          now,
          { amount: swing.damage },
          random,
        );
      }
      if (swing.blocked) {
        dispatchTrigger(
          state,
          ledger,
          defender,
          "on_block",
          attacker,
          armyById,
          now,
          { amount: swing.damage },
          random,
        );
      }
    }
  }

  for (const armyId of [...ledger.healed]) {
    const army = armyById.get(armyId);
    if (army)
      dispatchTrigger(state, ledger, army, "on_heal", null, armyById, now);
  }

  for (const army of state.engagedArmies()) {
    army.skills.forEach((skill) => {
      skill.effects.forEach((effect, effectIndex) => {
        if (!effect.triggers.includes("on_interval")) return;
        const periodSeconds = resolveAmount(skill, effect.tick);
        if (periodSeconds <= 0) return;

        const key = `${skill.skillId}:${effectIndex}`;
        army.intervalNextAt ??= {};
        const nextAt = army.intervalNextAt[key];
        if (nextAt === undefined) {
          army.intervalNextAt[key] = now + periodSeconds * 1000;
          return;
        }
        if (now < nextAt) return;

        army.intervalNextAt[key] = now + periodSeconds * 1000;
        if (!standingConditionsMet(army, skill, effect)) return;
        applyTriggeredEffect(
          state,
          ledger,
          army,
          null,
          skill,
          effect,
          armyById,
          now,
        );
      });
    });
  }
}

function castsManually(army: BattleArmy): boolean {
  return Boolean(army.marchId);
}

function castableSkill(
  army: BattleArmy,
  skillId: string | null | undefined,
): EquippedSkill | null {
  return (
    army.skills.find(
      (skill) =>
        skill.type === "active" &&
        skill.rageRequirement > 0 &&
        (!skillId || skill.skillId === skillId) &&
        army.rage >= skill.rageRequirement,
    ) ?? null
  );
}

function takeQueuedCast(army: BattleArmy): EquippedSkill | null {
  const skillId = army.pendingCastSkillId;
  army.pendingCastSkillId = null;
  if (!skillId) return null;
  return castableSkill(army, skillId);
}

export type SkillCastRejection =
  | "NOT_IN_BATTLE"
  | "NOT_YOUR_MARCH"
  | "SKILL_NOT_FOUND"
  | "NOT_ENOUGH_RAGE"
  | "SILENCED";

export function requestSkillCast(
  kingdomId: string,
  marchId: string,
  skillId?: string | null,
  now: number = Date.now(),
): { ok: true; skillId: string } | { ok: false; error: SkillCastRejection } {
  const battleId = battleIdByParticipant.get(marchId);
  const state = battleId ? activeBattles.get(battleId) : undefined;
  const army = state?.armies.find((entry) => entry.id === marchId);
  if (!army || army.eliminated || army.disengaged) {
    return { ok: false, error: "NOT_IN_BATTLE" };
  }
  if (army.kingdomId !== kingdomId) {
    return { ok: false, error: "NOT_YOUR_MARCH" };
  }

  const known = army.skills.some(
    (skill) =>
      skill.type === "active" &&
      skill.rageRequirement > 0 &&
      (!skillId || skill.skillId === skillId),
  );
  if (!known) return { ok: false, error: "SKILL_NOT_FOUND" };
  if (hasActiveStatus(army, "silence", now)) {
    return { ok: false, error: "SILENCED" };
  }

  const skill = castableSkill(army, skillId);
  if (!skill) return { ok: false, error: "NOT_ENOUGH_RAGE" };

  army.pendingCastSkillId = skill.skillId;
  return { ok: true, skillId: skill.skillId };
}

export function castReadySkills(
  state: BattleState,
  ledger: TurnDamageLedger,
  now: number,
  random: RandomSource = Math.random,
): SkillCastEvent[] {
  const events: SkillCastEvent[] = [];
  const engaged = state.engagedArmies();
  const armyById = new Map(engaged.map((army) => [army.id, army]));

  for (const army of engaged) {
    if (hasActiveStatus(army, "silence", now)) {
      const interrupted = army.skills.find(
        (skill) => skill.skillId === army.pendingCastSkillId,
      );
      if (interrupted)
        state.chronicle.interrupted(
          state.currentTurn,
          army.id,
          interrupted,
          "silenced",
        );
      army.pendingCastSkillId = null;
      continue;
    }

    const skill = castsManually(army)
      ? takeQueuedCast(army)
      : readyActiveSkill(army);
    if (!skill) continue;

    const target = pickCastTarget(state, army, armyById);
    if (skill.targetType !== "self" && !target) {
      battleTrace(
        state.battleId,
        state.currentTurn,
        `cast "${skill.name}" by ${armyLabel(army)} dropped: no target`,
      );
      continue;
    }

    army.rage = Math.max(0, army.rage - skill.rageRequirement);
    state.chronicle.cast(
      state.currentTurn,
      army.id,
      skill,
      skill.targetType === "self" ? null : (target?.id ?? null),
    );
    battleTrace(
      state.battleId,
      state.currentTurn,
      `cast "${skill.name}" L${skill.level} by ${armyLabel(army)}${target ? ` on ${armyLabel(target)}` : ""} cost=${skill.rageRequirement} rageLeft=${army.rage}`,
    );
    applyCastEffects(state, ledger, army, target, skill, now, random);

    const event: SkillCastEvent = {
      combatantId: army.id,
      skillId: skill.skillId,
      skillName: skill.name,
      animationKey: skill.animationKey,
    };
    if (target) event.targetCombatantId = target.id;
    events.push(event);
  }

  return events;
}

export async function runBattleTick(battleId: string): Promise<void> {
  const battleState = activeBattles.get(battleId);
  if (!battleState) return;

  battleState.currentTurn += 1;
  const now = Date.now();
  for (const army of battleState.engagedArmies()) {
    if (!battleState.chronicle.isPrepared(army.id))
      battleState.chronicle.lifecycle(
        battleState.currentTurn,
        army.id,
        "joined",
        opponentsOf(battleState, army.id),
      );
    const bonuses = standingBonuses(army);
    battleState.chronicle.prepare({ armyId: army.id, bonuses });
    army.activeGatedSkillIds ??= new Set(
      bonuses
        .filter((bonus) => bonus.gated)
        .map((bonus) => bonus.skill.skillId),
    );
  }

  if (battleState.currentTurn > maxTurnsPerBattle()) {
    console.warn(`[Battle ${battleId}] hit MAX_BATTLE_SECONDS — force-ending`);
    await endBattle(battleId);
    return;
  }

  const skillById = new Map(
    battleState.armies.flatMap((army) =>
      army.skills.map((skill) => [skill.skillId, skill] as const),
    ),
  );
  for (const army of battleState.armies) {
    const live = !army.eliminated && !army.disengaged;
    if (live) {
      for (const entry of army.statuses)
        if (entry.expiresAt <= now)
          battleState.chronicle.expired(battleState.currentTurn, army.id, {
            kind: "status",
            status: entry.status,
          });
      for (const modifier of army.modifiers) {
        if (modifier.expiresAt > now) continue;
        const source = skillById.get(modifier.skillId);
        if (source)
          battleState.chronicle.expired(battleState.currentTurn, army.id, {
            kind: "modifier",
            skill: {
              skillId: source.skillId,
              name: source.name,
              level: modifier.skillLevel ?? source.level,
            },
            stat: modifier.stat,
            percent: modifier.percent,
          });
      }
      if (army.shield && army.shield.expiresAt <= now)
        battleState.chronicle.expired(battleState.currentTurn, army.id, {
          kind: "shield",
        });
    }
    pruneExpiredStatuses(army, now);
    pruneExpiredModifiers(army, now);
    if (army.shield && army.shield.expiresAt <= now) delete army.shield;
  }

  const healthyBeforeByArmyId = new Map(
    battleState.armies.map((army) => [army.id, sumHealthyTroops(army)]),
  );
  const groupHealthyBefore = new Map(
    battleState.armies.map((army) => [
      army.id,
      army.troopGroups.map((group) => group.healthyCount),
    ]),
  );

  if (battleTraceEnabled()) {
    battleTrace(
      battleId,
      battleState.currentTurn,
      `turn start: ${battleState.armies.map(describeArmyForTrace).join(" | ")}`,
    );
  }

  const { positions, moving, gone, marchRows } = await loadArmyPositions(
    battleState,
    now,
  );
  await applyMeleeSlow(battleState, positions, marchRows, now);
  recordFacings(battleState, positions, moving, marchRows, now);
  refreshMomentum(battleState, now);
  chronicleFormations(battleState, now);
  for (const army of gone) {
    if (army.disengaged || army.eliminated) continue;
    battleTrace(
      battleId,
      battleState.currentTurn,
      `left the map ${armyLabel(army)}`,
    );
    await releaseArmy(battleState, army);
  }

  const ledger = newTurnDamageLedger();
  await resolveChargeStrikes(battleState, ledger, now);
  tickDots(battleState, ledger, now);
  const castEvents = castReadySkills(battleState, ledger, now);
  await syncCastPace(battleState, now);
  const castArmyIds = new Set(castEvents.map((event) => event.combatantId));

  const attacksByArmyId = new Map<string, number>();
  for (const army of battleState.engagedArmies()) {
    attacksByArmyId.set(army.id, drainTurnAttacks(army, now));
  }

  const armyById = new Map(battleState.armies.map((army) => [army.id, army]));
  const edgeDistanceOf: EdgeDistanceOf = (firstArmyId, secondArmyId) =>
    edgeDistanceBetween(armyById, positions, firstArmyId, secondArmyId);

  for (const army of battleState.engagedArmies()) {
    if (army.harmless || !isAttackSuppressed(army, now)) continue;
    battleState.chronicle.suppressed(
      battleState.currentTurn,
      army.id,
      hasActiveStatus(army, "stun", now) ? "stunned" : "disarmed",
    );
  }

  const pairs = computeTurnDamage(
    battleState.armies,
    battleState.engagements,
    now,
    (attackerArmyId, defenderArmyId) =>
      battleState.edgeFatigueMultiplier(attackerArmyId, defenderArmyId) *
      formationMultiplier(
        armyById,
        positions,
        attackerArmyId,
        defenderArmyId,
        now,
      ),
    (armyId) => attacksByArmyId.get(armyId) ?? 0,
    Math.random,
    edgeDistanceOf,
    (armyId) => moving.has(armyId),
  );
  if (battleTraceEnabled())
    tracePairs(battleId, battleState.currentTurn, pairs);

  const incomingByArmyId = new Map<string, number>();
  for (const pair of pairs) {
    incomingByArmyId.set(
      pair.toArmyId,
      (incomingByArmyId.get(pair.toArmyId) ?? 0) + pair.damage,
    );
  }

  for (const [armyId, incomingDamage] of incomingByArmyId) {
    const army = armyById.get(armyId);
    if (!army) continue;

    const result = applyCasualties(army, incomingDamage, now);
    mergeCasualties(ledger.casualties, armyId, result);
    const contributingPairs = pairs.filter((pair) => pair.toArmyId === armyId);
    const killCredits = distributeProportionally(
      result.totalNewDead,
      contributingPairs.map((pair) => pair.damage),
    );
    const woundCredits = distributeProportionally(
      result.totalNewWounded,
      contributingPairs.map((pair) => pair.damage),
    );
    contributingPairs.forEach((pair, pairIndex) => {
      const absorbed =
        incomingDamage > 0
          ? (result.absorbedHp * pair.damage) / incomingDamage
          : 0;
      battleState.chronicle.damage(
        battleState.currentTurn,
        pair.fromArmyId,
        armyId,
        {
          skill: null,
          damageType: TROOP_DAMAGE_TYPE,
          dot: null,
          damage: pair.damage - absorbed,
          absorbed,
          crits: pair.swings.filter((swing) => swing.isCrit && !swing.evaded)
            .length,
          dodged: pair.swings.filter((swing) => swing.evaded).length,
          blocked: pair.swings.filter((swing) => swing.blocked).length,
          killed: killCredits[pairIndex] ?? 0,
          wounded: woundCredits[pairIndex] ?? 0,
          remaining: result.totalHealthyRemaining,
        },
      );
    });
    if (result.totalDamageTaken <= 0) {
      recordSwingHits(ledger, armyId, pairs, result);
    }
    if (battleTraceEnabled()) {
      battleTrace(
        battleId,
        battleState.currentTurn,
        `hit ${armyLabel(army)}: incoming=${num(incomingDamage)} taken=${num(result.totalDamageTaken)} dead=${result.totalNewDead} wounded=${result.totalNewWounded} healthy=${result.totalHealthyRemaining}`,
      );
    }
    if (result.totalDamageTaken <= 0) continue;
    army.troopsDirty = true;
    ledger.troopsChanged.add(armyId);

    const damageCredits = distributeProportionally(
      result.totalDamageTaken,
      contributingPairs.map((pair) => pair.damage),
    );

    const hitsForArmy = ledger.hits.get(armyId) ?? [];

    contributingPairs.forEach((pair, pairIndex) => {
      const attacker = armyById.get(pair.fromArmyId);
      if (!attacker) return;

      const creditedBodies = damageCredits[pairIndex] ?? 0;
      const bodiesPerSwing = distributeProportionally(
        creditedBodies,
        pair.swings.map((swing) => swing.damage),
      );
      pair.swings.forEach((swing, swingIndex) => {
        if (swing.damage <= 0) return;
        const hit: BattleDamageHit = {
          amount: bodiesPerSwing[swingIndex] ?? 0,
          hp: Math.round(swing.damage),
          type: TROOP_DAMAGE_TYPE,
          isCrit: swing.isCrit,
        };
        if (swing.evaded) hit.outcome = "dodge";
        else if (swing.blocked) hit.outcome = "block";
        else if (absorbOutcome(result)) hit.outcome = "absorb";
        hitsForArmy.push(hit);
      });

      ledger.damageCredit.set(
        attacker.id,
        (ledger.damageCredit.get(attacker.id) ?? 0) +
          (damageCredits[pairIndex] ?? 0),
      );
      battleState.recordDamageDealt(
        attacker.id,
        armyId,
        damageCredits[pairIndex] ?? 0,
      );

      const pairEdgeKey = edgeKey(pair.fromArmyId, pair.toArmyId);
      ledger.bodiesLostByEdge.set(
        pairEdgeKey,
        (ledger.bodiesLostByEdge.get(pairEdgeKey) ?? 0) +
          (damageCredits[pairIndex] ?? 0),
      );

      if (army.invulnerable) return;

      attacker.killsDealt += killCredits[pairIndex] ?? 0;
      attacker.woundedDealt += woundCredits[pairIndex] ?? 0;

      if (attacker.kingdomId && army.kingdomId) {
        bumpPendingKingdomStats(battleState, attacker.kingdomId, {
          kills: killCredits[pairIndex] ?? 0,
          woundedGiven: woundCredits[pairIndex] ?? 0,
        });
        bumpPendingKingdomStats(battleState, army.kingdomId, {
          deaths: killCredits[pairIndex] ?? 0,
          woundedReceived: woundCredits[pairIndex] ?? 0,
        });
      }
    });

    ledger.hits.set(armyId, hitsForArmy);
  }

  applyDeferredDots(battleState, pairs, now);
  fireCombatTriggers(battleState, ledger, pairs, now);
  await interruptFormingUnderAttack(battleState, ledger, now);
  recordBattlefieldCasualties(
    battleState,
    positions,
    ledger,
    groupHealthyBefore,
  );

  for (const army of battleState.armies) {
    if (!army.invulnerable) continue;
    restoreInvulnerableArmy(army);
    ledger.troopsChanged.delete(army.id);
  }

  const attackersByArmyId = new Map<string, Set<string>>();
  const hitsTakenByArmyId = new Map<string, number>();
  for (const pair of pairs) {
    if (pair.damage <= 0) continue;
    let attackers = attackersByArmyId.get(pair.toArmyId);
    if (!attackers) {
      attackers = new Set<string>();
      attackersByArmyId.set(pair.toArmyId, attackers);
    }
    attackers.add(pair.fromArmyId);
    hitsTakenByArmyId.set(
      pair.toArmyId,
      (hitsTakenByArmyId.get(pair.toArmyId) ?? 0) +
        (attacksByArmyId.get(pair.fromArmyId) ?? 1),
    );
  }

  const rageEntries: Array<{ combatantId: string; rage: number }> = [];
  for (const army of battleState.armies) {
    const dealt = ledger.damageCredit.get(army.id) ?? 0;
    const taken = ledger.casualties.get(army.id)?.totalDamageTaken ?? 0;

    let gained = 0;
    if (dealt > 0) {
      gained +=
        BATTLE_CONFIG.RAGE_PER_ATTACK * (attacksByArmyId.get(army.id) ?? 1);
    }
    if (taken > 0) {
      const attackerCount = attackersByArmyId.get(army.id)?.size ?? 1;
      const hitsTaken = hitsTakenByArmyId.get(army.id) ?? 1;
      gained +=
        BATTLE_CONFIG.RAGE_PER_HIT_TAKEN * hitsTaken +
        BATTLE_CONFIG.RAGE_PER_EXTRA_ATTACKER * (attackerCount - 1);
    }

    const triggeredRage = ledger.triggeredRage.get(army.id) ?? 0;
    if (triggeredRage > 0) {
      const pooledRage = (army.rageCarry ?? 0) + triggeredRage;
      const wholeRage = Math.floor(pooledRage);
      army.rageCarry = pooledRage - wholeRage;
      gained += wholeRage;
    }

    if (
      gained === 0 &&
      !castArmyIds.has(army.id) &&
      !ledger.rageDrained.has(army.id)
    )
      continue;

    if (battleTraceEnabled()) {
      battleTrace(
        battleId,
        battleState.currentTurn,
        `rage ${armyLabel(army)}: +${gained} (attacks=${attacksByArmyId.get(army.id) ?? 0} dealt=${num(dealt)} hitsTaken=${hitsTakenByArmyId.get(army.id) ?? 0} attackers=${attackersByArmyId.get(army.id)?.size ?? 0} triggered=${num(triggeredRage)}) → ${Math.min(BATTLE_CONFIG.RAGE_MAX, army.rage + gained)}`,
      );
    }
    army.rage = Math.min(BATTLE_CONFIG.RAGE_MAX, army.rage + gained);
    rageEntries.push({ combatantId: army.id, rage: army.rage });
  }

  const activeEdgeKeys = new Set(
    pairs.map((pair) => edgeKey(pair.fromArmyId, pair.toArmyId)),
  );
  for (const activeEdgeKey of activeEdgeKeys) {
    const [firstArmyId, secondArmyId] = activeEdgeKey.split("|") as [
      string,
      string,
    ];
    const pairPoolBefore =
      (healthyBeforeByArmyId.get(firstArmyId) ?? 0) +
      (healthyBeforeByArmyId.get(secondArmyId) ?? 0);
    const progressThreshold = Math.max(
      1,
      BATTLE_CONFIG.STALL_CASUALTY_FRACTION_PER_SECOND *
        BATTLE_CONFIG.TICK_SECONDS *
        pairPoolBefore,
    );
    if ((ledger.bodiesLostByEdge.get(activeEdgeKey) ?? 0) < progressThreshold) {
      battleState.stalledTurnsByEdge.set(
        activeEdgeKey,
        (battleState.stalledTurnsByEdge.get(activeEdgeKey) ?? 0) + 1,
      );
    }
  }

  for (const armyId of ledger.troopsChanged) {
    const army = armyById.get(armyId);
    if (army) broadcastArmyTroops(army);
  }

  const defeatWitnesses = new Map(
    battleState.armies
      .filter(
        (army) =>
          !army.eliminated && !army.disengaged && sumHealthyTroops(army) <= 0,
      )
      .map((army) => [army.id, opponentsOf(battleState, army.id)] as const),
  );
  for (const army of battleState.armies) {
    if (army.eliminated || army.disengaged) continue;
    if (sumHealthyTroops(army) > 0) continue;

    army.eliminated = true;
    battleState.chronicle.lifecycle(
      battleState.currentTurn,
      army.id,
      "defeated",
      defeatWitnesses.get(army.id) ?? [],
    );
    battleTrace(
      battleId,
      battleState.currentTurn,
      `eliminated ${armyLabel(army)}`,
    );
    removeAllEngagements(battleState.engagements, army.id);
    if (army.marchId) {
      await persistMarchArmyTroops(army);
      battleIdByParticipant.delete(army.id);
      const marchService = new MarchService(db);
      const plunderer = topDamageKingdom(battleState, army);
      const plunder = await marchService.surrenderCargo(
        army.marchId,
        plunderer,
      );
      if (plunder && plunderer)
        await announcePlunder(battleState, army, plunderer, plunder);
      await syncMelee(army, false, now);
      clearTimedSpeed(army.id);
      await marchService.forceRecallDefeatedMarch(army.marchId);
    }
    if (army.npcId) {
      battleIdByParticipant.delete(army.id);
      const defeat = await markNpcDefeated(army.npcId);
      if (defeat !== null) {
        await awardNpcLoot(battleState, army, defeat);
      }
    }
  }

  await releaseIdleArmies(battleState);
  await advanceNpcArmies(battleState, positions);

  const turnRecord: BattleTurnRecord = {
    turnNumber: battleState.currentTurn,
    armies: battleState.armies.map((army) => ({
      armyId: army.id,
      damageDealt: ledger.damageCredit.get(army.id) ?? 0,
      deadTaken: ledger.casualties.get(army.id)?.totalNewDead ?? 0,
      woundedTaken: ledger.casualties.get(army.id)?.totalNewWounded ?? 0,
      healthyAfter: sumHealthyTroops(army),
    })),
    casts: castEvents.map((event) => ({
      armyId: event.combatantId,
      skillName: event.skillName,
    })),
  };
  battleState.recordTurn(turnRecord);

  const damagedEntries = turnRecord.armies
    .filter(
      (record) =>
        record.deadTaken + record.woundedTaken > 0 ||
        (ledger.hits.get(record.armyId)?.length ?? 0) > 0,
    )
    .map((record) => {
      const damage = record.deadTaken + record.woundedTaken;
      const hits = ledger.hits.get(record.armyId) ?? [];
      return {
        combatantId: record.armyId,
        damage,
        hits:
          hits.length > 0
            ? hits
            : [
                {
                  amount: damage,
                  hp: 0,
                  type: TROOP_DAMAGE_TYPE,
                  isCrit: false,
                },
              ],
      };
    });
  const battleMarchIds = marchIdsIn(battleState);
  if (damagedEntries.length > 0) {
    roomRegistry.broadcastBattleArmiesDamaged(
      battleId,
      damagedEntries,
      battleMarchIds,
      BATTLE_CONFIG.TICK_SECONDS * 1000,
    );
  }
  const healedEntries = [...ledger.heals].map(([combatantId, heals]) => ({
    combatantId,
    heals,
  }));
  if (healedEntries.length > 0) {
    roomRegistry.broadcastBattleArmiesHealed(
      battleId,
      healedEntries,
      battleMarchIds,
      BATTLE_CONFIG.TICK_SECONDS * 1000,
    );
  }
  if (rageEntries.length > 0) {
    roomRegistry.broadcastBattleRageChanged(
      battleId,
      BATTLE_CONFIG.RAGE_MAX,
      rageEntries,
      battleMarchIds,
    );
  }
  if (castEvents.length > 0) {
    roomRegistry.broadcastBattleSkillsCast(
      battleId,
      castEvents,
      battleMarchIds,
    );
  }
  announceGatedPassives(battleState, now);
  const debuffEntries = takeNewDebuffs(battleState);
  if (debuffEntries.length > 0) {
    roomRegistry.broadcastBattleDebuffsApplied(
      battleId,
      debuffEntries,
      battleMarchIds,
    );
  }
  publishBattleEffects(battleState, battleMarchIds, now);
  const procEntries = takeNewProcs(battleState);
  if (procEntries.length > 0) {
    roomRegistry.broadcastBattleSkillsTriggered(
      battleId,
      procEntries,
      battleMarchIds,
    );
  }

  if (!battleState.hasAnyEngagement()) {
    await endBattle(battleId);
    return;
  }

  await disengageOutOfRangeArmies(battleState, positions);
  await releaseIdleArmies(battleState);
  if (!battleState.hasAnyEngagement()) {
    await endBattle(battleId);
    return;
  }

  scheduleBattleTick(battleId, computeNextTickTime());
}

async function releaseIdleArmies(state: BattleState): Promise<void> {
  for (const army of state.engagedArmies()) {
    const opponents = state.engagements.get(army.id);
    if (opponents && opponents.size > 0) continue;
    console.log(
      `[Battle ${state.battleId}] ${army.id} released — no opponents left`,
    );
    await releaseArmy(state, army);
  }
}

type ArmyPosition = { x: number; y: number } | null;

function formationMultiplier(
  armyById: Map<string, BattleArmy>,
  positions: Map<string, ArmyPosition>,
  attackerArmyId: string,
  defenderArmyId: string,
  nowMs: number,
): number {
  const defender = armyById.get(defenderArmyId);
  const attacker = armyById.get(attackerArmyId);
  const defenderPosition = positions.get(defenderArmyId);
  const attackerPosition = positions.get(attackerArmyId);
  if (!defender?.formationRow || !attacker) return 1;
  if (!defenderPosition || !attackerPosition) return 1;
  const formation = effectiveFormation(defender.formationRow, nowMs);
  if (formation.phase !== "formed") return 1;
  const healthy = sumHealthyTroops(attacker);
  const cavalry = attacker.troopGroups
    .filter((group) => group.type === "cavalry")
    .reduce((sum, group) => sum + group.healthyCount, 0);
  return formationDamageTakenMultiplier(
    formation,
    defender.formationRow.formationFacing,
    defenderPosition,
    attackerPosition,
    healthy > 0 ? cavalry / healthy : 0,
  );
}

function recordBattlefieldCasualties(
  state: BattleState,
  positions: Map<string, ArmyPosition>,
  ledger: TurnDamageLedger,
  groupHealthyBefore: Map<string, number[]>,
): void {
  for (const [armyId, result] of ledger.casualties) {
    if (!(result.totalNewDead > 0)) continue;
    const army = state.armies.find((entry) => entry.id === armyId);
    const position = positions.get(armyId);
    if (!army || !position || army.invulnerable) continue;
    const before = groupHealthyBefore.get(armyId) ?? [];
    const drops = army.troopGroups.map((group, index) =>
      Math.max(0, (before[index] ?? group.healthyCount) - group.healthyCount),
    );
    let totalDrop = drops.reduce((sum, drop) => sum + drop, 0);
    let weights = drops;
    if (totalDrop <= 0) {
      weights = army.troopGroups.map((group) =>
        Math.max(0, group.startingHealthyCount),
      );
      totalDrop = weights.reduce((sum, weight) => sum + weight, 0);
    }
    if (totalDrop <= 0) continue;
    const mix = army.troopGroups.map((group, index) => ({
      type: group.type,
      faction: group.faction,
      tier: group.tier,
      count: (result.totalNewDead * (weights[index] ?? 0)) / totalDrop,
    }));
    recordCasualties(position.x, position.y, result.totalNewDead, mix);
  }
}

async function loadArmyPositions(
  state: BattleState,
  nowMs: number,
): Promise<{
  positions: Map<string, ArmyPosition>;
  moving: Set<string>;
  gone: BattleArmy[];
  marchRows: Map<string, PacedLeg>;
}> {
  const positionByArmyId = new Map<string, ArmyPosition>();
  const moving = new Set<string>();
  const gone: BattleArmy[] = [];
  const engaged = state.engagedArmies();
  const marchIds = engaged
    .map((army) => army.marchId)
    .filter((marchId): marchId is string => Boolean(marchId));

  const marchRowById = new Map<string, PacedLeg>();
  if (marchIds.length > 0) {
    const marchRows = await db
      .select(PACED_LEG_COLUMNS)
      .from(marches)
      .where(inArray(marches.id, marchIds));
    for (const row of marchRows) marchRowById.set(row.id, row);
  }

  for (const army of engaged) {
    if (army.npcId) {
      positionByArmyId.set(army.id, { x: army.npcX ?? 0, y: army.npcY ?? 0 });
      if (army.npcMoving) moving.add(army.id);
      continue;
    }
    const row = army.marchId ? marchRowById.get(army.marchId) : undefined;
    if (!row || row.status === "arrived" || row.status === "garrisoned") {
      gone.push(army);
      positionByArmyId.set(army.id, null);
      continue;
    }
    army.formationRow = {
      formation: row.formation,
      formationPhase: row.formationPhase,
      formationPhaseEndsAt: row.formationPhaseEndsAt,
      formationFacing: row.formationFacing,
    };
    positionByArmyId.set(
      army.id,
      MarchService.computeCurrentPosition(row, nowMs),
    );
    if (marchRowIsMoving(row, nowMs)) moving.add(army.id);
  }
  for (const [armyId, position] of positionByArmyId)
    if (position) state.lastPositionByArmyId.set(armyId, position);
  return { positions: positionByArmyId, moving, gone, marchRows: marchRowById };
}

function armyInMelee(
  state: BattleState,
  armyById: Map<string, BattleArmy>,
  positions: Map<string, ArmyPosition>,
  army: BattleArmy,
): boolean {
  if (!positions.get(army.id)) return false;
  for (const opponentId of state.engagements.get(army.id) ?? []) {
    const opponent = armyById.get(opponentId);
    if (!opponent || opponent.eliminated || opponent.disengaged) continue;
    if (!positions.get(opponentId)) continue;
    const edge = edgeDistanceBetween(armyById, positions, army.id, opponentId);
    if (canReach(BATTLE_CONFIG.MELEE_RANGE, edge)) return true;
  }
  return false;
}

async function applyMeleeSlow(
  state: BattleState,
  positions: Map<string, ArmyPosition>,
  marchRows: Map<string, PacedLeg>,
  nowMs: number,
): Promise<void> {
  const armyById = new Map(state.armies.map((army) => [army.id, army]));
  const marchService = new MarchService(db);
  for (const army of state.engagedArmies()) {
    const inMelee = armyInMelee(state, armyById, positions, army);
    if (inMelee !== isArmyInMelee(army.id))
      state.chronicle.melee(state.currentTurn, army.id, inMelee);
    if (inMelee && !isArmyInMelee(army.id)) noteDebuff(army, "slow", nowMs);
    await syncMelee(army, inMelee, nowMs);
    if (!army.marchId) continue;
    const row = marchRows.get(army.marchId);
    if (!row) continue;
    const wanted = combatSpeedMultiplier(army.id, nowMs);
    army.appliedPace = wanted;
    if (samePace(MarchService.legMultiplier(row), wanted)) continue;
    await marchService.retimeLeg(row, wanted, nowMs);
  }
}

function syncMelee(
  army: BattleArmy,
  inMelee: boolean,
  nowMs: number,
): Promise<void> {
  const wasInMelee = isArmyInMelee(army.id);
  setArmyInMelee(army.id, inMelee);
  if (wasInMelee === inMelee || !army.marchId) return Promise.resolve();
  const momentum = inMelee
    ? suspendMomentum(army.id)
    : restartMomentum(army.id, nowMs);
  if (!momentum) return Promise.resolve();
  return new MarchService(db).saveMomentum(army.marchId, momentum);
}

function refreshSpeedState(army: BattleArmy, nowMs: number): void {
  army.momentumStacks = momentumStacks(army.id, nowMs);
  army.paceBonusPercent =
    ((1 + (army.standingSpeedPercent ?? 0) / 100) *
      (1 + speedBonusPercent(army.id, nowMs) / 100) -
      1) *
    100;
}

const WEDGE_STRIKE: EquippedSkill = {
  skillId: "wedge_strike",
  name: "Wedge Charge",
  type: "triggered",
  targetType: "single",
  rageRequirement: 0,
  animationKey: null,
  level: 1,
  effects: [
    damage(table(BATTLE_CONFIG.WEDGE_STRIKE_DAMAGE), {
      triggers: "on_charge",
      damageType: "physical",
    }),
  ],
  attributes: {},
};

export function chargePayloadOf(army: BattleArmy): EquippedSkill {
  return (
    army.skills.find((skill) =>
      skill.effects.some((effect) => effect.triggers.includes("on_charge")),
    ) ?? WEDGE_STRIKE
  );
}

export async function resolveChargeStrikes(
  state: BattleState,
  ledger: TurnDamageLedger,
  nowMs: number,
  random: RandomSource = Math.random,
): Promise<void> {
  for (const army of state.engagedArmies()) {
    const pending = army.pendingCharge;
    if (!pending) continue;
    delete army.pendingCharge;
    const target = state.armies.find((entry) => entry.id === pending.targetId);
    if (!target || target.eliminated || target.disengaged) continue;
    refreshSpeedState(army, nowMs);
    const payload = chargePayloadOf(army);
    state.chronicle.charge(state.currentTurn, army.id, payload, target.id);
    battleTrace(
      state.battleId,
      state.currentTurn,
      `charge "${payload.name}" by ${armyLabel(army)} through ${armyLabel(target)} stacks=${army.momentumStacks ?? 0}`,
    );
    state.chargeOrigins.set(army.id, pending.from);
    applyCastEffects(
      state,
      ledger,
      army,
      target,
      payload,
      nowMs,
      random,
      "on_charge",
    );
    state.chargeOrigins.delete(army.id);
    noteCharge(army.id, nowMs);
    await spendMomentum(state, army, nowMs);
  }
}

async function spendMomentum(
  state: BattleState,
  army: BattleArmy,
  nowMs: number,
): Promise<void> {
  const skill = momentumSkillOf(army);
  const spent = army.momentumStacks ?? 0;
  const restarted = restartMomentum(army.id, nowMs);
  refreshSpeedState(army, nowMs);
  if (!restarted) return;
  if (army.marchId)
    await new MarchService(db).saveMomentum(army.marchId, restarted);
  if (!skill) return;
  army.chronicledMomentum = army.momentumStacks ?? 0;
  state.chronicle.momentum(state.currentTurn, army.id, skill, spent, "charge");
}

function publishBattleEffects(
  state: BattleState,
  battleMarchIds: string[],
  nowMs: number,
): void {
  const skillById = skillsInBattle(state.armies);
  publishEffects(
    state.armies
      .filter((army) => notClaimedElsewhere(army, state.battleId))
      .map((army) => ({
        combatantId: army.id,
        effects: battleArmyEffects(army, skillById, nowMs),
      })),
    battleMarchIds,
  );
}

function publishExitEffects(state: BattleState): void {
  const nowMs = Date.now();
  publishEffects(
    state.armies
      .filter((army) => notClaimedElsewhere(army, state.battleId))
      .map((army) => ({
        combatantId: army.id,
        effects: worldEffects(army.id, army.formationRow ?? null, nowMs),
      })),
    marchIdsIn(state),
  );
}

function notClaimedElsewhere(army: BattleArmy, battleId: string): boolean {
  const owner = battleIdByParticipant.get(army.id);
  return owner === undefined || owner === battleId;
}

function momentumSkillOf(army: BattleArmy): EquippedSkill | null {
  return (
    army.skills.find((skill) =>
      skill.effects.some((effect) => effect.kind === "momentum"),
    ) ?? null
  );
}

export function refreshMomentum(state: BattleState, nowMs: number): void {
  for (const army of state.engagedArmies()) {
    refreshSpeedState(army, nowMs);
    const skill = momentumSkillOf(army);
    if (!skill) continue;
    const stacks = army.momentumStacks ?? 0;
    if (army.chronicledMomentum === stacks) continue;
    const previous = army.chronicledMomentum;
    army.chronicledMomentum = stacks;
    state.chronicle.momentum(
      state.currentTurn,
      army.id,
      skill,
      stacks,
      previous !== undefined && stacks < previous
        ? momentumLossReason(army.id)
        : "gain",
    );
  }
}

async function syncCastPace(state: BattleState, nowMs: number): Promise<void> {
  for (const army of state.engagedArmies()) {
    if (!army.marchId) continue;
    const wanted = combatSpeedMultiplier(army.id, nowMs);
    if (army.appliedPace !== undefined && samePace(army.appliedPace, wanted))
      continue;
    if (await new MarchService(db).ensurePace(army.marchId))
      army.appliedPace = wanted;
  }
}

function armyFacing(
  state: BattleState,
  army: BattleArmy,
  armyById: Map<string, BattleArmy>,
  positions: Map<string, ArmyPosition>,
  moving: Set<string>,
  marchRows: Map<string, PacedLeg>,
  nowMs: number,
): number | null {
  const position = positions.get(army.id);
  if (!position) return null;
  if (
    army.formationRow &&
    effectiveFormation(army.formationRow, nowMs).phase === "formed"
  )
    return army.formationRow.formationFacing;
  if (army.marchId && moving.has(army.id)) {
    const row = marchRows.get(army.marchId);
    const heading = row ? MarchService.currentHeading(row, nowMs) : null;
    if (heading !== null) return heading;
  }
  let nearest: { x: number; y: number } | null = null;
  let nearestDistance = Infinity;
  for (const opponentId of state.engagements.get(army.id) ?? []) {
    const opponent = armyById.get(opponentId);
    const opponentPosition = positions.get(opponentId);
    if (!opponent || opponent.eliminated || !opponentPosition) continue;
    const distance = Math.hypot(
      opponentPosition.x - position.x,
      opponentPosition.y - position.y,
    );
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = opponentPosition;
    }
  }
  if (!nearest || nearestDistance < 1e-6) return null;
  return Math.atan2(nearest.y - position.y, nearest.x - position.x);
}

function recordFacings(
  state: BattleState,
  positions: Map<string, ArmyPosition>,
  moving: Set<string>,
  marchRows: Map<string, PacedLeg>,
  nowMs: number,
): void {
  const armyById = new Map(state.armies.map((army) => [army.id, army]));
  state.positionsThisTick = positions;
  state.facingByArmyId.clear();
  for (const army of state.engagedArmies()) {
    const facing = armyFacing(
      state,
      army,
      armyById,
      positions,
      moving,
      marchRows,
      nowMs,
    );
    if (facing !== null) state.facingByArmyId.set(army.id, facing);
  }
}

export function outsideFrontArc(
  facing: number,
  targetPosition: { x: number; y: number },
  attackerPosition: { x: number; y: number },
  halfArcDegrees: number,
): boolean {
  const dx = attackerPosition.x - targetPosition.x;
  const dy = attackerPosition.y - targetPosition.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return false;
  const cosine = (dx * Math.cos(facing) + dy * Math.sin(facing)) / length;
  const degrees =
    (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
  return degrees > halfArcDegrees;
}

export function strikesFromFlank(
  state: BattleState,
  attacker: BattleArmy,
  target: BattleArmy,
): boolean {
  const facing = state.facingByArmyId.get(target.id);
  const targetPosition = state.positionsThisTick.get(target.id);
  const attackerPosition =
    state.chargeOrigins.get(attacker.id) ??
    state.positionsThisTick.get(attacker.id);
  if (facing === undefined || !targetPosition || !attackerPosition)
    return false;
  return outsideFrontArc(
    facing,
    targetPosition,
    attackerPosition,
    BATTLE_CONFIG.FLANK_FRONT_HALF_ARC_DEGREES,
  );
}

async function restoreMarchPace(army: BattleArmy): Promise<void> {
  if (army.marchId) await new MarchService(db).ensurePace(army.marchId);
}

export async function withdrawMarchFromBattle(
  marchId: string,
): Promise<boolean> {
  const battleId = battleIdByParticipant.get(marchId);
  if (!battleId) return false;
  const settling = settlingBattles.get(battleId);
  if (settling) {
    await settling;
    return true;
  }
  const state = activeBattles.get(battleId);
  if (!state) return false;
  const army = state.armies.find((entry) => entry.id === marchId);
  if (!army || army.eliminated) return false;
  if (army.releasing) {
    await army.releasing;
    return true;
  }
  if (army.disengaged) return false;
  battleTrace(battleId, state.currentTurn, `withdrawn ${armyLabel(army)}`);
  await releaseArmy(state, army);
  return true;
}

export function liveNpcPosition(
  npcId: string,
): { x: number; y: number } | null {
  const battleId = battleIdByParticipant.get(npcId);
  if (!battleId) return null;
  const state = activeBattles.get(battleId);
  const army = state?.armies.find((entry) => entry.id === npcId);
  if (!army || army.npcX === undefined || army.npcY === undefined) return null;
  return { x: army.npcX, y: army.npcY };
}

function marchRowIsMoving(
  row: {
    status: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints: string | null;
    departedAt: Date;
    arrivesAt: Date;
  },
  nowMs: number,
): boolean {
  if (row.status === "holding" || row.status === "garrisoned") return false;
  if (!row.pathPoints && row.startX === row.endX && row.startY === row.endY)
    return false;
  return row.departedAt.getTime() <= nowMs && row.arrivesAt.getTime() > nowMs;
}

function edgeDistanceBetween(
  armyById: Map<string, BattleArmy>,
  positions: Map<string, ArmyPosition>,
  firstArmyId: string,
  secondArmyId: string,
): number {
  const first = armyById.get(firstArmyId);
  const second = armyById.get(secondArmyId);
  const firstPosition = positions.get(firstArmyId);
  const secondPosition = positions.get(secondArmyId);
  if (!first || !second || !firstPosition || !secondPosition) return 0;
  const centerDistance = Math.hypot(
    secondPosition.x - firstPosition.x,
    secondPosition.y - firstPosition.y,
  );
  return Math.max(
    0,
    centerDistance - first.standoffRadius - second.standoffRadius,
  );
}

const persistedNpcCell = new Map<string, string>();

async function persistNpcPosition(
  npcId: string,
  position: { x: number; y: number },
): Promise<void> {
  const mapX = Math.round(position.x);
  const mapY = Math.round(position.y);
  const cell = `${mapX},${mapY}`;
  if (persistedNpcCell.get(npcId) === cell) return;
  try {
    const result = await db.execute(sql`
      UPDATE npcs SET map_x = ${mapX}, map_y = ${mapY}
      WHERE id = ${npcId}::uuid
        AND NOT EXISTS (
          SELECT 1 FROM npcs AS other
          WHERE other.map_x = ${mapX} AND other.map_y = ${mapY}
            AND other.id <> ${npcId}::uuid
        )
    `);
    if ((result.rowCount ?? 0) > 0) persistedNpcCell.set(npcId, cell);
  } catch (err) {
    console.error(`[BattleService] npc ${npcId} position persist failed:`, err);
  }
}

async function advanceNpcArmies(
  state: BattleState,
  positions: Map<string, ArmyPosition>,
): Promise<void> {
  for (const army of state.armies) {
    if (!army.npcId || army.eliminated || army.disengaged || army.harmless)
      continue;
    army.npcMoving = false;
    const speed = (army.moveSpeed ?? 0) * combatSpeedMultiplier(army.id);
    if (speed <= 0) continue;
    const own = positions.get(army.id);
    if (!own) continue;

    const hold = holdRangeOfArmy(army);
    let chase: {
      position: { x: number; y: number };
      edge: number;
      opponentId: string;
    } | null = null;
    for (const opponentId of state.engagements.get(army.id) ?? []) {
      const opponent = state.armies.find((entry) => entry.id === opponentId);
      const position = positions.get(opponentId);
      if (!opponent || !position || opponent.eliminated || opponent.disengaged)
        continue;
      const edge = Math.max(
        0,
        Math.hypot(position.x - own.x, position.y - own.y) -
          army.standoffRadius -
          opponent.standoffRadius,
      );
      if (!chase || edge < chase.edge) chase = { position, edge, opponentId };
    }
    if (!chase || chase.edge <= hold + COMBAT_CONTACT_TOLERANCE) continue;

    const closeBy = Math.min(
      speed * BATTLE_CONFIG.TICK_SECONDS,
      chase.edge - hold,
    );
    if (closeBy <= 0) continue;
    const dx = chase.position.x - own.x;
    const dy = chase.position.y - own.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 0) continue;
    const next = {
      x: own.x + (dx / distance) * closeBy,
      y: own.y + (dy / distance) * closeBy,
    };
    if (npcCanChase(army) && distanceFromHome(army, next) > NPC_LEASH_RADIUS) {
      battleTrace(
        state.battleId,
        state.currentTurn,
        `leash ${armyLabel(army)} at (${num(own.x)}, ${num(own.y)}), evading home`,
      );
      await releaseArmy(state, army, "evaded");
      continue;
    }
    army.npcX = next.x;
    army.npcY = next.y;
    army.npcMoving = true;
    state.chronicle.pursue(state.currentTurn, army.id, chase.opponentId);
    positions.set(army.id, next);
    battleTrace(
      state.battleId,
      state.currentTurn,
      `advance ${armyLabel(army)} → (${num(next.x)}, ${num(next.y)}) edge=${num(chase.edge)} hold=${num(hold)}`,
    );
    roomRegistry.broadcastNpcMoved(
      army.npcId,
      next.x,
      next.y,
      BATTLE_CONFIG.TICK_SECONDS * 1000,
    );
    await persistNpcPosition(army.npcId, next);
  }
}

async function disengageOutOfRangeArmies(
  state: BattleState,
  positions: Map<string, ArmyPosition>,
): Promise<void> {
  const marchArmies = state
    .engagedArmies()
    .filter((army): army is BattleArmy & { marchId: string } =>
      Boolean(army.marchId),
    );
  if (marchArmies.length === 0) return;

  const positionByArmyId = positions;
  const marchRows = await db
    .select({
      id: marches.id,
      status: marches.status,
      startX: marches.startX,
      startY: marches.startY,
      endX: marches.endX,
      endY: marches.endY,
      pathPoints: marches.pathPoints,
      departedAt: marches.departedAt,
      arrivesAt: marches.arrivesAt,
    })
    .from(marches)
    .where(
      inArray(
        marches.id,
        marchArmies.map((army) => army.marchId),
      ),
    );
  const marchRowById = new Map(marchRows.map((row) => [row.id, row]));
  for (const army of marchArmies) {
    const row = marchRowById.get(army.marchId);
    positionByArmyId.set(
      army.id,
      row ? MarchService.computeCurrentPosition(row) : null,
    );
  }

  const armyById = new Map(state.armies.map((army) => [army.id, army]));

  for (const army of marchArmies) {
    const position = positionByArmyId.get(army.id);

    if (!position) {
      await releaseArmy(state, army);
      continue;
    }

    const opponentIds = state.engagements.get(army.id);
    if (!opponentIds || opponentIds.size === 0) continue;

    for (const opponentId of [...opponentIds]) {
      const opponent = armyById.get(opponentId);
      const opponentPosition = positionByArmyId.get(opponentId);
      if (!opponent || !opponentPosition) continue;

      const distance = Math.hypot(
        opponentPosition.x - position.x,
        opponentPosition.y - position.y,
      );
      const breakDistance =
        army.standoffRadius +
        opponent.standoffRadius +
        COMBAT_CONTACT_TOLERANCE +
        Math.max(reachOfArmy(army), reachOfArmy(opponent));

      if (
        npcCanChase(opponent) &&
        distanceFromHome(opponent, position) <= NPC_LEASH_RADIUS + breakDistance
      )
        continue;

      if (distance > breakDistance) {
        console.log(
          `[Battle ${state.battleId}] engagement broken — ${army.id} out of ` +
            `range of ${opponentId}`,
        );
        state.chronicle.breakOff(state.currentTurn, army.id, opponentId);
        removeEngagement(state.engagements, army.id, opponentId);
      }
    }
  }
}

function npcCanChase(army: BattleArmy): boolean {
  return (
    Boolean(army.npcId) &&
    !army.harmless &&
    (army.moveSpeed ?? 0) > 0 &&
    army.npcHomeX !== undefined &&
    army.npcHomeY !== undefined
  );
}

function distanceFromHome(
  army: BattleArmy,
  position: { x: number; y: number },
): number {
  if (army.npcHomeX === undefined || army.npcHomeY === undefined) return 0;
  return Math.hypot(position.x - army.npcHomeX, position.y - army.npcHomeY);
}

async function resetNpcAfterFight(army: BattleArmy): Promise<void> {
  if (!army.npcId) return;
  roomRegistry.broadcastNpcTroopsChanged(
    army.npcId,
    army.troopGroups.map((group) => ({
      troopId: group.troopId,
      name: group.name,
      type: group.type,
      faction: group.faction,
      tier: group.tier,
      count: group.startingHealthyCount,
      woundedCount: group.startingWoundedCount,
      attackRange: group.attackRange,
    })),
  );

  if (army.npcHomeX === undefined || army.npcHomeY === undefined) return;
  const fromX = army.npcX ?? army.npcHomeX;
  const fromY = army.npcY ?? army.npcHomeY;
  if (Math.hypot(army.npcHomeX - fromX, army.npcHomeY - fromY) < 0.5) return;

  const baseSpeed =
    (army.moveSpeed ?? 0) > 0 ? army.moveSpeed! : NPC_RETURN_FALLBACK_SPEED;
  const speed = baseSpeed * NPC_RETURN_SPEED_MULTIPLIER;

  for (const cell of cellsNearestFirst(army.npcHomeX, army.npcHomeY)) {
    const distance = Math.hypot(cell.x - fromX, cell.y - fromY);
    const durationMs = Math.round((distance / speed) * 1000);
    const inTransitUntil = new Date(Date.now() + durationMs);
    let claimed = false;
    try {
      const result = await db.execute(sql`
        UPDATE npcs SET map_x = ${cell.x}, map_y = ${cell.y},
          returning_until = ${inTransitUntil.toISOString()}::timestamp
        WHERE id = ${army.npcId}::uuid
          AND status <> 'defeated'
          AND NOT EXISTS (
            SELECT 1 FROM npcs AS other
            WHERE other.map_x = ${cell.x} AND other.map_y = ${cell.y}
              AND other.id <> ${army.npcId}::uuid
          )
      `);
      claimed = (result.rowCount ?? 0) > 0;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
    if (!claimed) continue;
    persistedNpcCell.set(army.npcId, `${cell.x},${cell.y}`);
    army.npcX = cell.x;
    army.npcY = cell.y;
    roomRegistry.broadcastNpcMoved(army.npcId, cell.x, cell.y, durationMs);
    return;
  }
  console.warn(
    `[BattleService] npc ${army.npcId} found no free cell near home (${army.npcHomeX}, ${army.npcHomeY})`,
  );
}

const HOME_SEARCH_RADIUS = 3;

function cellsNearestFirst(
  centerX: number,
  centerY: number,
): { x: number; y: number }[] {
  const cells: { x: number; y: number; distance: number }[] = [];
  for (
    let offsetX = -HOME_SEARCH_RADIUS;
    offsetX <= HOME_SEARCH_RADIUS;
    offsetX++
  )
    for (
      let offsetY = -HOME_SEARCH_RADIUS;
      offsetY <= HOME_SEARCH_RADIUS;
      offsetY++
    )
      cells.push({
        x: centerX + offsetX,
        y: centerY + offsetY,
        distance: Math.hypot(offsetX, offsetY),
      });
  return cells.sort((first, second) => first.distance - second.distance);
}

async function releaseArmy(
  state: BattleState,
  army: BattleArmy,
  departure: ChronicleLifecycle = "left",
): Promise<void> {
  if (army.releasing) return army.releasing;
  if (!army.eliminated) {
    if (isArmyInMelee(army.id))
      state.chronicle.melee(state.currentTurn, army.id, false);
    state.chronicle.lifecycle(state.currentTurn, army.id, departure, [
      ...(state.foughtWith.get(army.id) ?? []),
    ]);
  }
  army.releasing = (async () => {
    army.disengaged = true;
    removeAllEngagements(state.engagements, army.id);
    if (army.marchId) await persistMarchArmyTroops(army);
    clearArmyRage(state, [army]);
    await settleArmyFighting(army);
    if (army.marchId) await resyncNpcEngagement(state);
    forgetParticipant(army.id, state.battleId);
    army.released = true;
  })();
  return army.releasing;
}

const settlingBattles = new Map<string, Promise<void>>();

async function endBattle(battleId: string): Promise<void> {
  const battleState = activeBattles.get(battleId);
  if (!battleState) return;

  activeBattles.delete(battleId);
  cancelBattleSchedule(battleId);
  startNpcCleanups(battleState);

  const finishing = finishBattle(battleId, battleState);
  settlingBattles.set(battleId, finishing);
  try {
    await finishing;
  } finally {
    settlingBattles.delete(battleId);
  }
}

async function finishBattle(
  battleId: string,
  battleState: BattleState,
): Promise<void> {
  const survivors = new Set(
    battleState.armies
      .filter((army) => !army.eliminated && sumHealthyTroops(army) > 0)
      .map((army) => army.id),
  );

  console.log(
    `[Battle ${battleId}] ended after ${battleState.currentTurn} turns — ` +
      `${survivors.size}/${battleState.armies.length} armies standing`,
  );

  clearArmyRage(battleState, battleState.armies);
  await settleBattleArmies(battleId, battleState);

  const involvedKingdomIds = new Set(
    battleState.armies
      .map((army) => army.kingdomId)
      .filter((kingdomId): kingdomId is string => Boolean(kingdomId)),
  );
  for (const kingdomId of involvedKingdomIds) {
    try {
      await recomputeKingdomPower(db, kingdomId);
    } catch (err) {
      console.error(
        `[Battle ${battleId}] power recompute failed for kingdom ${kingdomId}:`,
        err,
      );
    }
  }

  const endedArmies: BattleEndedArmy[] = battleState.armies.map((army) => ({
    ...buildArmyIdentity(army),
    armyId: army.id,
    won: survivors.has(army.id),
  }));

  roomRegistry.broadcastBattleEnded({
    battleId,
    armies: endedArmies,
  });
  publishExitEffects(battleState);

  const report: BattleReport = {
    battleId,
    totalTurns: battleState.currentTurn,
    startedAt: battleState.startedAt.toISOString(),
    endedAt: new Date().toISOString(),
    armies: battleState.armies.map((army) => ({
      ...buildArmyIdentity(army),
      armyId: army.id,
      won: survivors.has(army.id),
      troopGroups: mapTroopGroupsForReport(army),
    })),
    turnHistory: battleState.turnHistory,
  };

  const participantPlayerIds = await resolveBattlePlayerIds(battleState);
  if (participantPlayerIds.length > 0) {
    roomRegistry.sendBattleResult(participantPlayerIds, report);
  }

  let xpAwards: CommanderXpAward[] = [];
  try {
    xpAwards = await awardCommanderXp(battleState, survivors);
    await broadcastCommanderProgress(xpAwards);
  } catch (err) {
    console.error(`[Battle ${battleId}] commander XP award failed:`, err);
  }

  try {
    if (!isPracticeBattle(battleState)) {
      await sendBattleReportMails(battleState, survivors, xpAwards);
    }
  } catch (err) {
    console.error(`[Battle ${battleId}] battle-report mail failed:`, err);
  }
}

async function settleBattleArmies(
  battleId: string,
  battleState: BattleState,
): Promise<void> {
  const unsettled: BattleArmy[] = [];

  for (const army of battleState.armies) {
    try {
      if (army.marchId && army.troopsDirty) {
        await persistMarchArmyTroops(army);
      }
    } catch (err) {
      console.error(
        `[Battle ${battleId}] troop persist failed for ${army.id}:`,
        err,
      );
    }
    if (army.released) continue;
    try {
      await settleArmyFighting(army);
    } catch (err) {
      console.error(`[Battle ${battleId}] release failed for ${army.id}:`, err);
      unsettled.push(army);
    }
  }

  for (const army of unsettled) {
    try {
      await settleArmyFighting(army);
    } catch (err) {
      console.error(
        `[Battle ${battleId}] release retry failed for ${army.id}; march ${army.marchId ?? army.npcId} left as battling:`,
        err,
      );
    }
  }

  try {
    await flushKingdomStats(battleState);
  } catch (err) {
    console.error(`[Battle ${battleId}] kingdom stats flush failed:`, err);
  }

  for (const army of battleState.armies) {
    forgetParticipant(army.id, battleId);
  }
}

export function powerDestroyedBy(
  battleState: BattleState,
  army: BattleArmy,
): number {
  let destroyed = 0;

  for (const other of battleState.armies) {
    if (!areHostile(army, other)) continue;
    if (other.npcId && !other.eliminated) continue;

    const share = damageShare(battleState, army, other);
    if (share <= 0) continue;

    for (const group of other.troopGroups) {
      const lost =
        group.startingHealthyCount +
        group.startingWoundedCount -
        (group.healthyCount + group.woundedCount);
      if (lost > 0) destroyed += lost * group.power * share;
    }
  }

  return destroyed;
}

export function damageShare(
  battleState: BattleState,
  attacker: BattleArmy,
  victim: BattleArmy,
): number {
  const byAttacker = battleState.damageDealtTo.get(victim.id);
  if (!byAttacker) return 0;
  let total = 0;
  for (const dealt of byAttacker.values()) total += dealt;
  if (total <= 0) return 0;
  return (byAttacker.get(attacker.id) ?? 0) / total;
}

async function awardCommanderXp(
  battleState: BattleState,
  survivors: Set<string>,
): Promise<CommanderXpAward[]> {
  const awards: CommanderXpAward[] = [];

  for (const army of battleState.armies) {
    if (!army.commanderProgress?.length) continue;

    const gained = combatXpFor(
      powerDestroyedBy(battleState, army),
      survivors.has(army.id),
    );
    if (gained <= 0) continue;

    for (const entry of army.commanderProgress) {
      const share = Math.floor(gained * entry.xpShare);
      if (share <= 0) continue;

      const ownedCommander = and(
        eq(kingdomCommanders.id, entry.kingdomCommanderId),
        eq(kingdomCommanders.kingdomId, entry.kingdomId),
      );
      const award = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            level: kingdomCommanders.level,
            experience: kingdomCommanders.experience,
          })
          .from(kingdomCommanders)
          .where(ownedCommander)
          .for("update");
        if (!current) return null;

        const progress = applyCommanderXp(
          current.level,
          current.experience,
          share,
        );
        await tx
          .update(kingdomCommanders)
          .set({ level: progress.level, experience: progress.experience })
          .where(ownedCommander);

        return {
          armyId: army.id,
          kingdomCommanderId: entry.kingdomCommanderId,
          kingdomId: entry.kingdomId,
          name: entry.name,
          gainedXp: share,
          levelBefore: current.level,
          level: progress.level,
          experience: progress.experience,
          leveledUp: progress.level > current.level,
        };
      });
      if (award) awards.push(award);
    }
  }

  return awards;
}

async function broadcastCommanderProgress(
  awards: CommanderXpAward[],
): Promise<void> {
  if (awards.length === 0) return;

  const kingdomIds = Array.from(
    new Set(awards.map((award) => award.kingdomId)),
  );
  const rows = await db.query.kingdoms.findMany({
    where: inArray(kingdoms.id, kingdomIds),
    columns: { id: true, playerId: true },
  });
  const playerIdByKingdomId = new Map(
    rows.map((row) => [row.id, row.playerId]),
  );

  for (const award of awards) {
    const playerId = playerIdByKingdomId.get(award.kingdomId);
    if (!playerId) continue;

    roomRegistry.sendCommanderProgress(playerId, {
      kingdomCommanderId: award.kingdomCommanderId,
      name: award.name,
      level: award.level,
      levelBefore: award.levelBefore,
      experience: award.experience,
      gainedXp: award.gainedXp,
      leveledUp: award.leveledUp,
    });
  }
}

export async function resetInterruptedBattles(): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.execute(sql`
    UPDATE marches AS m SET status = CASE
      WHEN m.returns_at IS NOT NULL THEN 'returning'::march_status
      WHEN m.gather_started_at IS NOT NULL AND EXISTS (
        SELECT 1 FROM nodes AS n WHERE n.occupied_by_march_id = m.id
      ) THEN 'gathering'::march_status
      WHEN m.arrives_at > ${nowIso}::timestamp THEN 'marching'::march_status
      ELSE 'holding'::march_status
    END
    WHERE m.status = 'battling'
  `);
  await db.execute(sql`
    UPDATE nodes AS n SET occupied_by_march_id = NULL
    WHERE n.occupied_by_march_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM marches AS m
        WHERE m.id = n.occupied_by_march_id AND m.status = 'gathering'
      )
  `);
  await db
    .update(npcs)
    .set({ status: "idle" })
    .where(eq(npcs.status, "engaging"));
  await new MarchService(db).restoreAllPaces();
}

export async function abortBattle(battleId: string): Promise<void> {
  const battleState = activeBattles.get(battleId);
  if (!battleState) return;

  activeBattles.delete(battleId);
  cancelBattleSchedule(battleId);
  startNpcCleanups(battleState);
  for (const army of battleState.armies) {
    forgetParticipant(army.id, battleId);
  }

  clearArmyRage(battleState, battleState.armies);
  for (const army of battleState.armies) {
    if (army.released) continue;
    await settleArmyFighting(army);
  }

  console.warn(
    `[Battle ${battleId}] aborted after ${battleState.currentTurn} turns — ` +
      `rolled back, no results persisted`,
  );

  roomRegistry.broadcastBattleEnded({
    battleId,
    armies: battleState.armies.map((army) => ({
      ...buildArmyIdentity(army),
      armyId: army.id,
      won: false,
    })),
  });
  publishExitEffects(battleState);

  for (const army of battleState.armies) {
    if (!army.marchId) continue;
    try {
      const trueCounts = await loadMarchTroops(db, army.marchId);
      roomRegistry.broadcastMarchTroopsChanged(army.marchId, trueCounts);
    } catch {}
  }
}

function buildArmyIdentity(army: BattleArmy): BattleSideIdentity {
  const identity: BattleSideIdentity = {};
  if (army.marchId) identity.marchId = army.marchId;
  if (army.kingdomId) identity.kingdomId = army.kingdomId;
  if (army.npcId) identity.npcId = army.npcId;
  return identity;
}

function mapTroopGroupsForReport(
  army: BattleArmy,
): BattleReportArmy["troopGroups"] {
  return army.troopGroups.map((group) => ({
    troopId: group.troopId,
    name: group.name,
    type: group.type,
    healthyCount: group.healthyCount,
    woundedCount: group.woundedCount,
  }));
}

async function resolveBattlePlayerIds(state: BattleState): Promise<string[]> {
  const kingdomIds = state.armies
    .map((army) => army.kingdomId)
    .filter((kingdomId): kingdomId is string => Boolean(kingdomId));

  if (kingdomIds.length === 0) return [];

  const rows = await db.query.kingdoms.findMany({
    where: inArray(kingdoms.id, kingdomIds),
    columns: { playerId: true },
  });

  return Array.from(new Set(rows.map((row) => row.playerId)));
}

function broadcastArmyTroops(army: BattleArmy): void {
  const troops = army.troopGroups.map((group) => ({
    troopId: group.troopId,
    name: group.name,
    type: group.type,
    faction: group.faction,
    tier: group.tier,
    count: group.healthyCount,
    woundedCount: group.woundedCount,
    attackRange: group.attackRange,
  }));
  if (army.marchId)
    roomRegistry.broadcastMarchTroopsChanged(army.marchId, troops);
  else if (army.npcId)
    roomRegistry.broadcastNpcTroopsChanged(army.npcId, troops);
}

async function persistMarchArmyTroops(army: BattleArmy): Promise<void> {
  if (!army.marchId || army.troopGroups.length === 0) return;

  const values = sql.join(
    army.troopGroups.map(
      (group) =>
        sql`(${group.troopId}::uuid, ${group.healthyCount}::int, ${group.woundedCount}::int)`,
    ),
    sql`, `,
  );

  await db.execute(sql`
    UPDATE march_troops AS mt SET
      count = v.count,
      wounded_count = v.wounded_count
    FROM (VALUES ${values}) AS v(troop_id, count, wounded_count)
    WHERE mt.march_id = ${army.marchId}
      AND mt.troop_id = v.troop_id
  `);
  await db
    .update(marches)
    .set({ holdRange: holdRangeOfArmy(army) })
    .where(eq(marches.id, army.marchId));
  await breakUnsupportedFormation(army);

  army.troopsDirty = false;
}

async function breakUnsupportedFormation(army: BattleArmy): Promise<void> {
  if (!army.marchId) return;
  for (const key of Object.keys(FORMATIONS) as FormationKey[]) {
    const supported = formationSupported(
      key,
      army.troopGroups.map((group) => ({
        type: group.type,
        count: group.healthyCount,
      })),
    );
    if (supported) continue;
    const [broken] = await db
      .update(marches)
      .set({ ...CLEAR_FORMATION })
      .where(and(eq(marches.id, army.marchId), eq(marches.formation, key)))
      .returning();
    if (broken) {
      roomRegistry.broadcastMarchFormationChanged(
        army.marchId,
        formationWire(broken),
      );
    }
  }
}

function marchIdsIn(state: BattleState): string[] {
  return state.armies
    .map((army) => army.marchId)
    .filter((marchId): marchId is string => Boolean(marchId));
}

function clearArmyRage(state: BattleState, armies: BattleArmy[]): void {
  const entries = armies
    .filter((army) => army.rage > 0)
    .map((army) => {
      army.rage = 0;
      return { combatantId: army.id, rage: 0 };
    });
  if (entries.length === 0) return;

  roomRegistry.broadcastBattleRageChanged(
    state.battleId,
    BATTLE_CONFIG.RAGE_MAX,
    entries,
    marchIdsIn(state),
  );
}

function engagedKingdomIds(state: BattleState): string[] {
  return Array.from(
    new Set(
      state.armies
        .filter((army) => army.marchId && !army.eliminated && !army.disengaged)
        .map((army) => army.kingdomId)
        .filter((kingdomId): kingdomId is string => Boolean(kingdomId)),
    ),
  );
}

async function markArmyFighting(
  army: BattleArmy,
  state: BattleState,
): Promise<boolean> {
  if (army.marchId) {
    if (!army.previousStatus) return false;
    const marked = await db
      .update(marches)
      .set({ status: "battling" })
      .where(
        and(
          eq(marches.id, army.marchId),
          eq(marches.status, army.previousStatus),
        ),
      )
      .returning({ id: marches.id });
    if (marked.length === 0) return false;
    roomRegistry.broadcastMarchUpdated(army.marchId, "battling");
    return true;
  }

  if (army.npcId) {
    const marked = await db
      .update(npcs)
      .set({ status: "engaging" })
      .where(and(eq(npcs.id, army.npcId), ne(npcs.status, "defeated")))
      .returning({ id: npcs.id });
    if (marked.length === 0) return false;
    roomRegistry.broadcastNpcStatusChanged(
      army.npcId,
      "engaging",
      engagedKingdomIds(state),
    );
    return true;
  }

  return false;
}

async function resyncNpcEngagement(state: BattleState): Promise<void> {
  for (const army of state.armies) {
    if (!army.npcId || army.eliminated || army.disengaged) continue;
    await markArmyFighting(army, state);
  }
}

async function clearArmyFighting(army: BattleArmy): Promise<void> {
  if (army.marchId) {
    const restored =
      army.previousStatus && army.previousStatus !== "battling"
        ? army.previousStatus
        : "holding";

    const [updated] = await db
      .update(marches)
      .set({ status: restored })
      .where(and(eq(marches.id, army.marchId), eq(marches.status, "battling")))
      .returning({
        id: marches.id,
        arrivesAt: marches.arrivesAt,
        returnsAt: marches.returnsAt,
      });

    if (updated) {
      if (restored === "marching") {
        scheduleMarchArrival(army.marchId, updated.arrivesAt);
      }
      if (restored === "gathering") {
        await new MarchService(db).refitGathering(army.marchId);
      }
      if (restored === "returning" || restored === "broken") {
        scheduleMarchReturn(
          army.marchId,
          updated.returnsAt ?? updated.arrivesAt,
        );
      }
      roomRegistry.broadcastMarchUpdated(
        army.marchId,
        restored,
        updated.returnsAt ?? undefined,
      );
    }
    return;
  }

  if (army.npcId) {
    const updated = await db
      .update(npcs)
      .set({ status: "idle" })
      .where(and(eq(npcs.id, army.npcId), eq(npcs.status, "engaging")))
      .returning({ id: npcs.id });

    if (updated.length > 0) {
      roomRegistry.broadcastNpcStatusChanged(army.npcId, "idle");
      try {
        await resetNpcAfterFight(army);
      } catch (err) {
        console.error(
          `[BattleService] npc ${army.npcId} reset after fight failed:`,
          err,
        );
      }
    }
  }
}

async function markNpcDefeated(
  npcId: string,
): Promise<{ lootMultiplier: number; level: number } | null> {
  const [defeated] = await db
    .update(npcs)
    .set({ status: "defeated", defeatedAt: new Date() })
    .where(and(eq(npcs.id, npcId), ne(npcs.status, "defeated")))
    .returning({ definitionId: npcs.npcDefinitionId });

  roomRegistry.broadcastNpcStatusChanged(npcId, "defeated");
  if (!defeated) return null;

  const [definition] = await db
    .select({
      lootMultiplier: npcDefinitions.lootMultiplier,
      level: npcDefinitions.level,
    })
    .from(npcDefinitions)
    .where(eq(npcDefinitions.id, defeated.definitionId))
    .limit(1);
  return {
    lootMultiplier: definition?.lootMultiplier ?? 1,
    level: definition?.level ?? 1,
  };
}

export function npcLootQuantity(lootMultiplier: number): number {
  if (!(lootMultiplier > 0)) return 0;
  return Math.max(1, Math.round(NPC_KILL_LOOT.quantity * lootMultiplier));
}

export function topDamageKingdom(
  battleState: BattleState,
  victim: BattleArmy,
): string | null {
  const damageByKingdom = new Map<string, number>();
  const damageByAttacker = battleState.damageDealtTo.get(victim.id);
  for (const army of battleState.armies) {
    if (!army.kingdomId || !areHostile(army, victim)) continue;
    const dealt = damageByAttacker?.get(army.id) ?? 0;
    damageByKingdom.set(
      army.kingdomId,
      (damageByKingdom.get(army.kingdomId) ?? 0) + dealt,
    );
  }

  let topKingdomId: string | null = null;
  let topDamage = 0;
  for (const [kingdomId, dealt] of damageByKingdom) {
    if (dealt > topDamage) {
      topKingdomId = kingdomId;
      topDamage = dealt;
    }
  }
  return topKingdomId;
}

export function topDamageArmyOfKingdom(
  battleState: BattleState,
  victim: BattleArmy,
  kingdomId: string,
): BattleArmy | null {
  const damageByAttacker = battleState.damageDealtTo.get(victim.id);
  let top: BattleArmy | null = null;
  let topDamage = -1;
  for (const army of battleState.armies) {
    if (army.kingdomId !== kingdomId || !areHostile(army, victim)) continue;
    const dealt = damageByAttacker?.get(army.id) ?? 0;
    if (dealt > topDamage) {
      top = army;
      topDamage = dealt;
    }
  }
  return top;
}

async function announcePlunder(
  battleState: BattleState,
  victim: BattleArmy,
  plundererKingdomId: string,
  plunder: Plunder,
): Promise<void> {
  const recipient = topDamageArmyOfKingdom(
    battleState,
    victim,
    plundererKingdomId,
  );
  if (recipient) {
    battleState.creditReward(
      recipient.id,
      "resources",
      plunder.resource,
      plunder.amount,
    );
    for (const [materialKey, quantity] of Object.entries(plunder.materials))
      battleState.creditReward(recipient.id, "items", materialKey, quantity);
  }
  await pushKingdomResources(db, plundererKingdomId);
  if (Object.keys(plunder.materials).length > 0) {
    const [kingdom] = await db
      .select({ playerId: kingdoms.playerId })
      .from(kingdoms)
      .where(eq(kingdoms.id, plundererKingdomId))
      .limit(1);
    if (kingdom?.playerId) roomRegistry.sendInventoryChanged(kingdom.playerId);
  }
  console.log(
    `[Battle ${battleState.battleId}] ${plundererKingdomId} plundered ` +
      `${plunder.amount} ${plunder.resource} from ${victim.id}`,
  );
}

async function awardNpcLoot(
  battleState: BattleState,
  npcArmy: BattleArmy,
  defeat: { lootMultiplier: number; level: number },
): Promise<void> {
  const quantity = npcLootQuantity(defeat.lootMultiplier);
  const lootKey = npcLootItemKey(defeat.level);
  if (quantity <= 0) return;

  const winnerKingdomId = topDamageKingdom(battleState, npcArmy);
  if (!winnerKingdomId) return;

  const [item] = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.key, lootKey))
    .limit(1);
  if (!item) {
    console.error(`[BattleService] loot item "${lootKey}" missing`);
    return;
  }

  await new ItemService(db).grantItem(winnerKingdomId, item.id, quantity);
  const recipient = topDamageArmyOfKingdom(
    battleState,
    npcArmy,
    winnerKingdomId,
  );
  if (recipient)
    battleState.creditReward(recipient.id, "items", lootKey, quantity);
  const [kingdom] = await db
    .select({ playerId: kingdoms.playerId })
    .from(kingdoms)
    .where(eq(kingdoms.id, winnerKingdomId))
    .limit(1);
  if (kingdom?.playerId) roomRegistry.sendInventoryChanged(kingdom.playerId);
}

async function loadCommanderProgress(
  kingdomId: string,
  commanderId: string | null,
  lieutenantId: string | null,
): Promise<BattleCommanderProgress[]> {
  const shareByCommanderId = new Map<string, number>();
  if (typeof commanderId === "string") shareByCommanderId.set(commanderId, 1);
  if (typeof lieutenantId === "string" && lieutenantId !== commanderId)
    shareByCommanderId.set(lieutenantId, LIEUTENANT_XP_FRACTION);

  if (shareByCommanderId.size === 0) return [];

  const rows = await db
    .select({
      kingdomCommanderId: kingdomCommanders.id,
      commanderId: kingdomCommanders.commanderId,
      name: commanders.name,
      level: kingdomCommanders.level,
      experience: kingdomCommanders.experience,
      starCount: kingdomCommanders.starCount,
    })
    .from(kingdomCommanders)
    .innerJoin(commanders, eq(commanders.id, kingdomCommanders.commanderId))
    .where(
      and(
        eq(kingdomCommanders.kingdomId, kingdomId),
        inArray(kingdomCommanders.commanderId, [...shareByCommanderId.keys()]),
      ),
    );

  return rows.map((row) => ({
    kingdomCommanderId: row.kingdomCommanderId,
    kingdomId,
    name: row.name,
    level: row.level,
    experience: row.experience,
    starCount: row.starCount,
    xpShare: shareByCommanderId.get(row.commanderId) ?? 0,
  }));
}

async function loadArmyFromMarch(marchId: string): Promise<BattleArmy | null> {
  const marchRow = await db.query.marches.findFirst({
    where: eq(marches.id, marchId),
    columns: {
      id: true,
      attackerKingdomId: true,
      standoffRadius: true,
      standingSpeedPercent: true,
      status: true,
      lieutenant: true,
    },
    with: {
      commander: {
        columns: {
          id: true,
          strength: true,
          dexterity: true,
          agility: true,
          intelligence: true,
          hitChance: true,
          evasionChance: true,
          blockChance: true,
          critChance: true,
          critDamage: true,
        },
      },
    },
  });
  if (!marchRow) {
    console.warn(`[BattleService] march ${marchId} not found`);
    return null;
  }
  if (
    marchRow.status === "arrived" ||
    marchRow.status === "broken" ||
    marchRow.status === "garrisoned"
  ) {
    return null;
  }

  const marchTroopRows = await loadMarchTroops(db, marchId);

  const troopGroups: BattleTroopGroup[] = marchTroopRows
    .filter((row) => row.count > 0)
    .map((row) => ({
      troopId: row.troopId,
      name: row.name,
      type: row.type,
      faction: row.faction,
      tier: row.tier,
      attack: row.attack,
      defense: row.defense,
      health: row.health,
      power: row.power,
      attackRange: row.attackRange,
      rolls: {
        hitChance: row.hitChance,
        evasionChance: row.evasionChance,
        blockChance: row.blockChance,
        critChance: row.critChance,
        critDamage: row.critDamage,
      },
      healthyCount: row.count,
      woundedCount: row.woundedCount,
      damageCarry: 0,
      healCarry: 0,
      startingHealthyCount: row.count,
      startingWoundedCount: row.woundedCount,
    }));

  if (troopGroups.length === 0) return null;

  const commander = marchRow.commander;

  const commanderProgress = await loadCommanderProgress(
    marchRow.attackerKingdomId,
    commander?.id ?? null,
    marchRow.lieutenant,
  );

  const skills = await commanderKit(db, marchRow.attackerKingdomId, {
    commanderId: commander?.id ?? null,
    lieutenantId: marchRow.lieutenant,
  });

  const lead = commanderProgress.find((entry) => entry.xpShare === 1);
  const leadLevel = lead?.level ?? 1;
  const leadStars = lead?.starCount ?? 0;

  const scaledAttributes = commander
    ? effectiveAttributes(
        {
          strength: commander.strength,
          dexterity: commander.dexterity,
          agility: commander.agility,
          intelligence: commander.intelligence,
        },
        leadLevel,
        leadStars,
        await commanderGearAttributes(
          db,
          marchRow.attackerKingdomId,
          commander.id,
        ),
      )
    : null;
  const attributeBonuses = scaledAttributes
    ? attributeCombatBonuses(scaledAttributes)
    : NEUTRAL_ATTRIBUTE_BONUSES;

  const rolls: CombatRollStats = commander
    ? {
        hitChance: commander.hitChance,
        evasionChance: commander.evasionChance,
        blockChance: commander.blockChance,
        critChance: commander.critChance + attributeBonuses.critChanceBonus,
        critDamage: commander.critDamage,
      }
    : { ...NEUTRAL_ROLLS };
  const rollOverrides = devRollOverrides.get(marchRow.attackerKingdomId);

  const attacksPerSecond = scaledAttributes
    ? resolveAttacksPerSecond({ agility: scaledAttributes.agility })
    : NEUTRAL_ATTACKS_PER_SECOND;

  return {
    id: marchRow.id,
    troopGroups,
    rolls,
    ...(rollOverrides ? { rollOverrides: { ...rollOverrides } } : {}),
    marchId: marchRow.id,
    kingdomId: marchRow.attackerKingdomId,
    allianceId: await allianceIdOfKingdom(db, marchRow.attackerKingdomId),
    statuses: [],
    attributeBonuses,
    skills,
    modifiers: [],
    invulnerable: false,
    harmless: false,
    eliminated: false,
    disengaged: false,
    troopsDirty: false,
    killsDealt: 0,
    woundedDealt: 0,
    rage: 0,
    attacksPerSecond,
    attackSpeedMultiplier: 1,
    attackCredit: 1,
    standoffRadius: marchRow.standoffRadius,
    standingSpeedPercent: marchRow.standingSpeedPercent,
    previousStatus: marchRow.status,
    commanderProgress,
  };
}

interface NpcDefinitionTroopRow {
  count: number;
  troop: {
    id: string;
    name: string;
    type: string;
    faction: string;
    tier: number;
    stats?: {
      power: number;
      attack: number;
      defense: number;
      health: number;
      attackRange?: number;
      speed?: number;
      hitChance?: number;
      evasionChance?: number;
      blockChance?: number;
      critChance?: number;
      critDamage?: number;
    };
  };
}

async function loadArmyFromNpc(npcId: string): Promise<BattleArmy | null> {
  const npcRow = await db.query.npcs.findFirst({
    where: eq(npcs.id, npcId),
    with: {
      definition: {
        with: {
          troops: { with: { troop: { with: { stats: true } } } },
        },
      },
    },
  });
  if (!npcRow) {
    console.warn(`[BattleService] npc ${npcId} not found`);
    return null;
  }
  if (npcRow.status === "defeated") return null;
  if (npcRow.inTransitUntil && npcRow.inTransitUntil.getTime() > Date.now())
    return null;

  const definition = (npcRow as any).definition as
    { invulnerable?: boolean; harmless?: boolean } | undefined;
  const definitionTroopRows = (npcRow as any).definition?.troops as
    NpcDefinitionTroopRow[] | undefined;

  if (!definitionTroopRows || definitionTroopRows.length === 0) return null;

  const troopGroups: BattleTroopGroup[] = definitionTroopRows
    .filter((definitionRow) => definitionRow.count > 0)
    .map((definitionRow) => ({
      troopId: definitionRow.troop.id,
      name: definitionRow.troop.name,
      type: definitionRow.troop.type,
      faction: definitionRow.troop.faction,
      tier: definitionRow.troop.tier,
      attack: definitionRow.troop.stats?.attack ?? 0,
      defense: definitionRow.troop.stats?.defense ?? 0,
      health: definitionRow.troop.stats?.health ?? 0,
      power: definitionRow.troop.stats?.power ?? 1,
      attackRange: definitionRow.troop.stats?.attackRange ?? 1,
      rolls: {
        hitChance:
          definitionRow.troop.stats?.hitChance ?? TROOP_BASE_ROLLS.hitChance,
        evasionChance:
          definitionRow.troop.stats?.evasionChance ??
          TROOP_BASE_ROLLS.evasionChance,
        blockChance:
          definitionRow.troop.stats?.blockChance ??
          TROOP_BASE_ROLLS.blockChance,
        critChance:
          definitionRow.troop.stats?.critChance ?? TROOP_BASE_ROLLS.critChance,
        critDamage:
          definitionRow.troop.stats?.critDamage ?? TROOP_BASE_ROLLS.critDamage,
      },
      healthyCount: definitionRow.count,
      woundedCount: 0,
      damageCarry: 0,
      healCarry: 0,
      startingHealthyCount: definitionRow.count,
      startingWoundedCount: 0,
    }));

  if (troopGroups.length === 0) return null;

  let moveSpeed = Infinity;
  for (const definitionRow of definitionTroopRows) {
    if (definitionRow.count <= 0) continue;
    const speed = definitionRow.troop.stats?.speed ?? 0;
    if (speed < moveSpeed) moveSpeed = speed;
  }

  return {
    id: npcId,
    troopGroups,
    rolls: { ...NEUTRAL_ROLLS },
    npcId,
    statuses: [],
    skills: [],
    modifiers: [],
    invulnerable: definition?.invulnerable ?? false,
    harmless: definition?.harmless ?? false,
    eliminated: false,
    disengaged: false,
    troopsDirty: false,
    killsDealt: 0,
    woundedDealt: 0,
    rage: 0,
    attacksPerSecond: NEUTRAL_ATTACKS_PER_SECOND,
    attackSpeedMultiplier: 1,
    attackCredit: 1,
    standoffRadius: npcRow.standoffRadius,
    npcX: npcRow.mapX,
    npcY: npcRow.mapY,
    npcHomeX: npcRow.homeX,
    npcHomeY: npcRow.homeY,
    moveSpeed: Number.isFinite(moveSpeed) ? moveSpeed : 0,
  };
}

function describeArmyForTrace(army: BattleArmy): string {
  let healthy = 0;
  let wounded = 0;
  for (const group of army.troopGroups) {
    healthy += group.healthyCount;
    wounded += group.woundedCount;
  }
  const flags = [
    army.eliminated ? "eliminated" : "",
    army.disengaged ? "disengaged" : "",
    army.shield ? `shield=${num(army.shield.amount)}` : "",
    army.statuses.length > 0
      ? `statuses=${army.statuses.map((status) => status.status).join("/")}`
      : "",
    army.modifiers.length > 0
      ? `mods=${army.modifiers
          .map(
            (modifier) =>
              `${modifier.stat}${modifier.percent >= 0 ? "+" : ""}${num(modifier.percent)}%`,
          )
          .join("/")}`
      : "",
    army.dots && army.dots.length > 0 ? `dots=${army.dots.length}` : "",
  ].filter(Boolean);
  return `${armyLabel(army)} healthy=${healthy} wounded=${wounded} rage=${army.rage} aps=${num(army.attacksPerSecond)}${flags.length > 0 ? ` ${flags.join(" ")}` : ""}`;
}

function tracePairs(battleId: string, turn: number, pairs: PairDamage[]): void {
  for (const pair of pairs) {
    const detail = pair.detail;
    const swings = pair.swings
      .map(
        (swing) =>
          `${num(swing.damage)}${swing.isCrit ? "C" : ""}${swing.evaded ? "E" : ""}${swing.blocked ? "B" : ""}${swing.variance !== undefined && swing.variance !== 1 ? `(×${num(swing.variance, 2)})` : ""}`,
      )
      .join(",");
    const edge = `${pair.fromArmyId.slice(0, 8)}→${pair.toArmyId.slice(0, 8)}`;
    if (!detail) {
      battleTrace(
        battleId,
        turn,
        `swing ${edge} swings=[${swings}] total=${num(pair.damage)}`,
      );
      continue;
    }
    const ratio =
      detail.effectiveAttack > 0
        ? detail.effectiveAttack / (detail.effectiveAttack + detail.defense)
        : 0;
    battleTrace(
      battleId,
      turn,
      `swing ${edge}: effAtk=${num(detail.effectiveAttack)} def=${num(detail.defense)} ratio=${num(ratio, 3)}^${BATTLE_CONFIG.RATIO_EXPONENT}=${num(ratio ** BATTLE_CONFIG.RATIO_EXPONENT, 3)} budget=${num(detail.effectiveAttack * BATTLE_CONFIG.DAMAGE_PER_TROOP_ATTACK_POINT)} share=${pct(detail.share)} fatigue=×${num(detail.pairMultiplier)} hit=${pct(detail.hitChance)} evade=${pct(detail.evasionChance)} block=${pct(detail.blockChance)} dmgTaken=×${num(detail.damageTakenMultiplier)} str=×${num(detail.attributeMultiplier)} base=${num(detail.swingBase)} swings(${detail.attacks})=[${swings}] total=${num(pair.damage)}${pair.deferredDot ? ` deferredDot=${num(pair.deferredDot.amount)}` : ""}`,
    );
  }
}

function formulaTextFor(skill: EquippedSkill, effect: SkillEffect): string {
  const parts: string[] = [];
  if (effect.amount) {
    parts.push(
      `amount=${describeFormula(effect.amount, skill.level, skill.attributes)}`,
    );
  }
  if (effect.duration) {
    parts.push(
      `duration=${describeFormula(effect.duration, skill.level, skill.attributes)}`,
    );
  }
  if (effect.chance) {
    parts.push(
      `chance=${describeFormula(effect.chance, skill.level, skill.attributes)}`,
    );
  }
  if (effect.targets) {
    parts.push(
      `targets=${describeFormula(effect.targets, skill.level, skill.attributes)}`,
    );
  }
  return parts.join(" ");
}

function recordSwingHits(
  ledger: TurnDamageLedger,
  armyId: string,
  pairs: PairDamage[],
  result: BattleCasualtyResult,
): void {
  for (const pair of pairs) {
    if (pair.toArmyId !== armyId) continue;
    for (const swing of pair.swings) {
      if (swing.damage <= 0) continue;
      const hit: BattleDamageHit = {
        amount: 0,
        hp: Math.round(swing.damage),
        type: TROOP_DAMAGE_TYPE,
        isCrit: swing.isCrit,
      };
      if (swing.evaded) hit.outcome = "dodge";
      else if (swing.blocked) hit.outcome = "block";
      else if (absorbOutcome(result)) hit.outcome = "absorb";
      pushHit(ledger, { id: armyId } as BattleArmy, hit);
    }
  }
}
