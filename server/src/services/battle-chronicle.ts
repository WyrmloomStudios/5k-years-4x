import type { BuffableStat, DamageOverTime } from "../db/schema.js";
import { BATTLE_CONFIG } from "../config/battle.config.js";

export type ChronicleDamageType = "normal" | "physical" | "magical" | "true";

export interface ChronicleSkill {
  skillId: string;
  name: string;
  level: number;
}

export type ChronicleFormationChange = "formed" | "broken" | "interrupted";

export type ChronicleMomentumChange =
  | "gain"
  | "melee"
  | "turn"
  | "halt"
  | "charge";

export type ChronicleLifecycle = "joined" | "defeated" | "left" | "evaded";

export type ChronicleExpiry =
  | { kind: "status"; status: string }
  | {
      kind: "modifier";
      skill: ChronicleSkill;
      stat: BuffableStat;
      percent: number;
    }
  | { kind: "shield" };

type ChronicleEntry =
  | {
      kind: "cast";
      second: number;
      actorId: string;
      skill: ChronicleSkill;
      subjectId: string | null;
    }
  | {
      kind: "stat";
      second: number;
      actorId: string;
      skill: ChronicleSkill;
      subjectId: string;
      stat: BuffableStat;
      percent: number;
      durationSeconds: number;
      count: number;
    }
  | {
      kind: "status";
      second: number;
      actorId: string;
      skill: ChronicleSkill;
      subjectId: string;
      status: string;
      durationSeconds: number;
      count: number;
    }
  | {
      kind: "shield";
      second: number;
      actorId: string;
      skill: ChronicleSkill;
      subjectId: string;
      amount: number;
    }
  | {
      kind: "cleanse";
      second: number;
      actorId: string;
      skill: ChronicleSkill;
      subjectId: string;
      count: number;
    }
  | {
      kind: "damage";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill | null;
      damageType: ChronicleDamageType;
      dot: DamageOverTime | null;
      damage: number;
      absorbed: number;
      killed: number;
      wounded: number;
      remaining: number;
      crits: number;
      dodged: number;
      blocked: number;
    }
  | {
      kind: "heal";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill;
      restored: number;
    }
  | {
      kind: "rage";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill;
      amount: number;
    }
  | {
      kind: "rageDrain";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill;
      amount: number;
    }
  | {
      kind: "flank";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill;
    }
  | {
      kind: "momentum";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill;
      stacks: number;
      reason: ChronicleMomentumChange;
    }
  | {
      kind: "charge";
      second: number;
      actorId: string;
      subjectId: string;
      skill: ChronicleSkill;
    }
  | {
      kind: "activate";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill;
      bonuses: { stat: BuffableStat; percent: number }[];
    }
  | {
      kind: "deactivate";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill;
    }
  | {
      kind: "critWindow";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill;
      durationSeconds: number;
    }
  | {
      kind: "lifecycle";
      second: number;
      actorId: string;
      subjectId: null;
      skill: null;
      event: ChronicleLifecycle;
    }
  | {
      kind: "melee";
      second: number;
      actorId: string;
      subjectId: null;
      skill: null;
      engaged: boolean;
    }
  | {
      kind: "formation";
      second: number;
      actorId: string;
      subjectId: null;
      skill: null;
      formation: string;
      change: ChronicleFormationChange;
    }
  | {
      kind: "breakOff";
      second: number;
      actorId: string;
      subjectId: string;
      skill: null;
    }
  | {
      kind: "interrupted";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill;
      reason: string;
    }
  | {
      kind: "suppressed";
      second: number;
      actorId: string;
      subjectId: null;
      skill: null;
      reason: string;
    }
  | {
      kind: "expired";
      second: number;
      actorId: string;
      subjectId: null;
      skill: ChronicleSkill | null;
      expiry: ChronicleExpiry;
    }
  | {
      kind: "pursue";
      second: number;
      actorId: string;
      subjectId: string;
      skill: null;
    };

export interface ChroniclePreparation {
  armyId: string;
  bonuses: { skill: ChronicleSkill; stat: BuffableStat; percent: number }[];
}

export interface ChronicleViewer {
  armyId: string;
  nameOf: (armyId: string) => string;
  isEnemy: (armyId: string) => boolean;
}

export interface ChronicleHit {
  skill: ChronicleSkill | null;
  damageType: ChronicleDamageType;
  dot: DamageOverTime | null;
  damage: number;
  absorbed: number;
  killed: number;
  wounded: number;
  remaining: number;
  crits?: number;
  dodged?: number;
  blocked?: number;
}

export function skillLinkKey(skill: ChronicleSkill): string {
  return `${skill.skillId}:${skill.level}`;
}

function asChronicleSkill(skill: ChronicleSkill): ChronicleSkill {
  return { skillId: skill.skillId, name: skill.name, level: skill.level };
}

export class BattleChronicle {
  constructor(
    private readonly opponentsOf: (armyId: string) => string[] = () => [],
  ) {}

  private readonly entriesByArmy = new Map<string, ChronicleEntry[]>();
  private readonly buckets = new Map<string, ChronicleEntry>();
  private readonly recipientsByEntry = new WeakMap<
    ChronicleEntry,
    Set<string>
  >();
  private bucketSecond = -1;
  private readonly prepared = new Set<string>();
  readonly preparations: ChroniclePreparation[] = [];

  private secondAt(turn: number): number {
    return Math.max(0, Math.floor((turn - 1) * BATTLE_CONFIG.TICK_SECONDS));
  }

  private audience(
    actorId: string,
    subjectId: string | null,
    witnesses: string[] = [],
  ): string[] {
    const armies = new Set([
      actorId,
      ...witnesses,
      ...this.opponentsOf(actorId),
    ]);
    if (subjectId) {
      armies.add(subjectId);
      for (const armyId of this.opponentsOf(subjectId)) armies.add(armyId);
    }
    return [...armies].sort();
  }

  private push(entry: ChronicleEntry, witnesses: string[] = []): void {
    this.deliver(
      entry,
      this.audience(entry.actorId, entry.subjectId, witnesses),
    );
  }

  private deliver(entry: ChronicleEntry, armies: string[]): void {
    for (const armyId of armies) {
      const list = this.entriesByArmy.get(armyId) ?? [];
      list.push(entry);
      this.entriesByArmy.set(armyId, list);
    }
  }

  private bucketsFor(second: number): Map<string, ChronicleEntry> {
    if (second !== this.bucketSecond) {
      this.buckets.clear();
      this.bucketSecond = second;
    }
    return this.buckets;
  }

  private bucketed<T extends ChronicleEntry>(
    turn: number,
    key: string,
    create: (second: number) => T,
    merge: (existing: T) => void,
  ): void {
    const second = this.secondAt(turn);
    const buckets = this.bucketsFor(second);
    const draft = create(second);
    const armies = this.audience(draft.actorId, draft.subjectId);
    const audienceKey = `${key}|${armies.join(",")}`;
    const existing = buckets.get(audienceKey) as T | undefined;
    if (existing) {
      merge(existing);
      return;
    }
    buckets.set(audienceKey, draft);
    this.recipientsByEntry.set(draft, new Set(armies));
    this.deliver(draft, armies);
  }

  private syncRemaining(
    actorId: string,
    armyId: string,
    remaining: number,
  ): void {
    const witnesses = new Set(this.audience(actorId, armyId));
    for (const bucket of this.buckets.values()) {
      if (bucket.kind !== "damage" || bucket.subjectId !== armyId) continue;
      const recipients = this.recipientsByEntry.get(bucket);
      if (!recipients) continue;
      if ([...recipients].every((recipientId) => witnesses.has(recipientId)))
        bucket.remaining = remaining;
    }
  }

  isPrepared(armyId: string): boolean {
    return this.prepared.has(armyId);
  }

  prepare(preparation: ChroniclePreparation): void {
    if (this.prepared.has(preparation.armyId)) return;
    this.prepared.add(preparation.armyId);
    if (preparation.bonuses.length === 0) return;
    this.preparations.push({
      armyId: preparation.armyId,
      bonuses: preparation.bonuses.map((bonus) => ({
        skill: asChronicleSkill(bonus.skill),
        stat: bonus.stat,
        percent: bonus.percent,
      })),
    });
  }

  cast(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string | null,
  ): void {
    this.push({
      kind: "cast",
      second: this.secondAt(turn),
      actorId,
      skill: asChronicleSkill(skill),
      subjectId,
    });
  }

  stat(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    stat: BuffableStat,
    percent: number,
    durationSeconds: number,
  ): void {
    this.bucketed(
      turn,
      `stat|${actorId}|${subjectId}|${skillLinkKey(skill)}|${stat}`,
      (second) => ({
        kind: "stat" as const,
        second,
        actorId,
        skill: asChronicleSkill(skill),
        subjectId,
        stat,
        percent,
        durationSeconds,
        count: 1,
      }),
      (existing) => {
        existing.count += 1;
        existing.percent = percent;
        existing.durationSeconds = durationSeconds;
      },
    );
  }

  status(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    status: string,
    durationSeconds: number,
  ): void {
    this.bucketed(
      turn,
      `status|${actorId}|${subjectId}|${skillLinkKey(skill)}|${status}`,
      (second) => ({
        kind: "status" as const,
        second,
        actorId,
        skill: asChronicleSkill(skill),
        subjectId,
        status,
        durationSeconds,
        count: 1,
      }),
      (existing) => {
        existing.count += 1;
        existing.durationSeconds = Math.max(
          existing.durationSeconds,
          durationSeconds,
        );
      },
    );
  }

  shield(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    amount: number,
  ): void {
    this.push({
      kind: "shield",
      second: this.secondAt(turn),
      actorId,
      skill: asChronicleSkill(skill),
      subjectId,
      amount,
    });
  }

  cleanse(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    count: number,
  ): void {
    if (count <= 0) return;
    this.push({
      kind: "cleanse",
      second: this.secondAt(turn),
      actorId,
      skill: asChronicleSkill(skill),
      subjectId,
      count,
    });
  }

  damage(
    turn: number,
    attackerId: string,
    defenderId: string,
    hit: ChronicleHit,
  ): void {
    if (hit.damage + hit.absorbed <= 0 && hit.killed + hit.wounded <= 0) {
      if ((hit.dodged ?? 0) + (hit.blocked ?? 0) <= 0) return;
    }
    this.bucketsFor(this.secondAt(turn));
    this.syncRemaining(attackerId, defenderId, hit.remaining);
    const source = hit.skill ? skillLinkKey(hit.skill) : (hit.dot ?? "attack");
    this.bucketed(
      turn,
      `damage|${attackerId}|${defenderId}|${source}|${hit.damageType}`,
      (second) => ({
        kind: "damage" as const,
        second,
        actorId: attackerId,
        subjectId: defenderId,
        skill: hit.skill ? asChronicleSkill(hit.skill) : null,
        damageType: hit.damageType,
        dot: hit.dot,
        damage: hit.damage,
        absorbed: hit.absorbed,
        killed: hit.killed,
        wounded: hit.wounded,
        remaining: hit.remaining,
        crits: hit.crits ?? 0,
        dodged: hit.dodged ?? 0,
        blocked: hit.blocked ?? 0,
      }),
      (existing) => {
        existing.damage += hit.damage;
        existing.absorbed += hit.absorbed;
        existing.killed += hit.killed;
        existing.wounded += hit.wounded;
        existing.crits += hit.crits ?? 0;
        existing.dodged += hit.dodged ?? 0;
        existing.blocked += hit.blocked ?? 0;
      },
    );
  }

  heal(
    turn: number,
    healerId: string,
    subjectId: string,
    skill: ChronicleSkill,
    restored: number,
    remaining: number,
  ): void {
    if (restored <= 0) return;
    this.bucketsFor(this.secondAt(turn));
    this.syncRemaining(healerId, subjectId, remaining);
    this.bucketed(
      turn,
      `heal|${healerId}|${subjectId}|${skillLinkKey(skill)}`,
      (second) => ({
        kind: "heal" as const,
        second,
        actorId: healerId,
        subjectId,
        skill: asChronicleSkill(skill),
        restored,
      }),
      (existing) => {
        existing.restored += restored;
      },
    );
  }

  rage(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    amount: number,
  ): void {
    if (amount <= 0) return;
    this.bucketed(
      turn,
      `rage|${actorId}|${subjectId}|${skillLinkKey(skill)}`,
      (second) => ({
        kind: "rage" as const,
        second,
        actorId,
        subjectId,
        skill: asChronicleSkill(skill),
        amount,
      }),
      (existing) => {
        existing.amount += amount;
      },
    );
  }

  rageDrain(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
    amount: number,
  ): void {
    if (amount <= 0) return;
    this.bucketed(
      turn,
      `rageDrain|${actorId}|${subjectId}|${skillLinkKey(skill)}`,
      (second) => ({
        kind: "rageDrain" as const,
        second,
        actorId,
        subjectId,
        skill: asChronicleSkill(skill),
        amount,
      }),
      (existing) => {
        existing.amount += amount;
      },
    );
  }

  flank(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
  ): void {
    this.push({
      kind: "flank",
      second: this.secondAt(turn),
      actorId,
      subjectId,
      skill: asChronicleSkill(skill),
    });
  }

  momentum(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    stacks: number,
    reason: ChronicleMomentumChange,
  ): void {
    this.push({
      kind: "momentum",
      second: this.secondAt(turn),
      actorId,
      subjectId: null,
      skill: asChronicleSkill(skill),
      stacks,
      reason,
    });
  }

  charge(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    subjectId: string,
  ): void {
    this.push({
      kind: "charge",
      second: this.secondAt(turn),
      actorId,
      subjectId,
      skill: asChronicleSkill(skill),
    });
  }

  activate(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    bonuses: { stat: BuffableStat; percent: number }[],
  ): void {
    this.push({
      kind: "activate",
      second: this.secondAt(turn),
      actorId,
      subjectId: null,
      skill: asChronicleSkill(skill),
      bonuses: bonuses.map(({ stat, percent }) => ({ stat, percent })),
    });
  }

  deactivate(turn: number, actorId: string, skill: ChronicleSkill): void {
    this.push({
      kind: "deactivate",
      second: this.secondAt(turn),
      actorId,
      subjectId: null,
      skill: asChronicleSkill(skill),
    });
  }

  critWindow(
    turn: number,
    actorId: string,
    skill: ChronicleSkill,
    durationSeconds: number,
  ): void {
    this.push({
      kind: "critWindow",
      second: this.secondAt(turn),
      actorId,
      subjectId: null,
      skill: asChronicleSkill(skill),
      durationSeconds,
    });
  }

  lifecycle(
    turn: number,
    armyId: string,
    event: ChronicleLifecycle,
    witnesses: string[],
  ): void {
    this.push(
      {
        kind: "lifecycle",
        second: this.secondAt(turn),
        actorId: armyId,
        subjectId: null,
        skill: null,
        event,
      },
      witnesses,
    );
  }

  melee(turn: number, armyId: string, engaged: boolean): void {
    this.push({
      kind: "melee",
      second: this.secondAt(turn),
      actorId: armyId,
      subjectId: null,
      skill: null,
      engaged,
    });
  }

  formation(
    turn: number,
    armyId: string,
    formation: string,
    change: ChronicleFormationChange,
    witnesses: string[],
  ): void {
    this.push(
      {
        kind: "formation",
        second: this.secondAt(turn),
        actorId: armyId,
        subjectId: null,
        skill: null,
        formation,
        change,
      },
      witnesses,
    );
  }

  breakOff(turn: number, armyId: string, opponentId: string): void {
    this.push({
      kind: "breakOff",
      second: this.secondAt(turn),
      actorId: armyId,
      subjectId: opponentId,
      skill: null,
    });
  }

  interrupted(
    turn: number,
    armyId: string,
    skill: ChronicleSkill,
    reason: string,
  ): void {
    this.push({
      kind: "interrupted",
      second: this.secondAt(turn),
      actorId: armyId,
      subjectId: null,
      skill: asChronicleSkill(skill),
      reason,
    });
  }

  suppressed(turn: number, armyId: string, reason: string): void {
    this.bucketed(
      turn,
      `suppressed|${armyId}|${reason}`,
      (second) => ({
        kind: "suppressed" as const,
        second,
        actorId: armyId,
        subjectId: null,
        skill: null,
        reason,
      }),
      () => undefined,
    );
  }

  expired(turn: number, armyId: string, expiry: ChronicleExpiry): void {
    const key =
      expiry.kind === "status"
        ? `status:${expiry.status}`
        : expiry.kind === "modifier"
          ? `modifier:${skillLinkKey(expiry.skill)}:${expiry.stat}`
          : "shield";
    this.bucketed(
      turn,
      `expired|${armyId}|${key}`,
      (second) => ({
        kind: "expired" as const,
        second,
        actorId: armyId,
        subjectId: null,
        skill:
          expiry.kind === "modifier" ? asChronicleSkill(expiry.skill) : null,
        expiry,
      }),
      () => undefined,
    );
  }

  pursue(turn: number, armyId: string, targetId: string): void {
    this.bucketed(
      turn,
      `pursue|${armyId}|${targetId}`,
      (second) => ({
        kind: "pursue" as const,
        second,
        actorId: armyId,
        subjectId: targetId,
        skill: null,
      }),
      () => undefined,
    );
  }

  entriesFor(armyId: string): ChronicleEntry[] {
    return this.entriesByArmy.get(armyId) ?? [];
  }
}

const COLOR_FRIEND = "#7BD88F";
const COLOR_FOE = "#FF6B6B";
const COLOR_NUMBER = "#FFD34D";
const COLOR_SKILL = "#E8C46B";
const COLOR_TIME = "#9AA3AD";

function paint(text: string, color: string): string {
  return `<color=${color}>${text}</color>`;
}

function count(value: number): string {
  return paint(Math.round(value).toLocaleString("en-US"), COLOR_NUMBER);
}

function percentText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return paint(`${rounded >= 0 ? "+" : ""}${rounded}%`, COLOR_NUMBER);
}

function seconds(value: number): string {
  return paint(`${Math.round(value * 10) / 10}s`, COLOR_NUMBER);
}

function times(value: number): string {
  return value > 1 ? ` ${paint(`×${value}`, COLOR_NUMBER)}` : "";
}

function skillLink(skill: ChronicleSkill): string {
  return `<link="skill:${skillLinkKey(skill)}">${paint(`[${skill.name}]`, COLOR_SKILL)}</link>`;
}

export function statLabel(stat: string): string {
  const spaced = stat
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  return spaced;
}

function damageTypeLabel(
  type: ChronicleDamageType,
  dot: DamageOverTime | null,
): string {
  if (dot) return statLabel(dot);
  if (type === "magical") return "Magical";
  if (type === "true") return "True";
  return "Physical";
}

function clock(second: number): string {
  const minutes = Math.floor(second / 60);
  return `${minutes}:${String(second % 60).padStart(2, "0")}`;
}

function statusVerb(status: string): string {
  const verbs: Record<string, string> = {
    stun: "stunned",
    root: "rooted",
    slow: "slowed",
    silence: "silenced",
    disarm: "disarmed",
    taunt: "taunted",
    fear: "feared",
    bleed: "bleeding",
    poison: "poisoned",
    burn: "burning",
  };
  return verbs[status] ?? status;
}

function lifecycleText(event: ChronicleLifecycle): string {
  switch (event) {
    case "joined":
      return "joins the battle";
    case "defeated":
      return "is defeated";
    case "left":
      return "leaves the battle";
    case "evaded":
      return "gives up the chase and returns home";
  }
}

function meleePenaltyPercent(): number {
  return (1 - BATTLE_CONFIG.MELEE_MOVE_SPEED_MULTIPLIER) * 100;
}

function describe(entry: ChronicleEntry, viewer: ChronicleViewer): string {
  const name = (armyId: string | null) =>
    armyId === null
      ? ""
      : paint(
          viewer.nameOf(armyId),
          viewer.isEnemy(armyId) ? COLOR_FOE : COLOR_FRIEND,
        );
  const owned = (armyId: string, skill: ChronicleSkill) =>
    `${name(armyId)}'s ${skillLink(skill)}`;

  switch (entry.kind) {
    case "cast":
      return `${name(entry.actorId)} casts ${skillLink(entry.skill)}${
        entry.subjectId && entry.subjectId !== entry.actorId
          ? ` on ${name(entry.subjectId)}`
          : ""
      }`;
    case "stat":
      return `${owned(entry.actorId, entry.skill)} gives ${name(entry.subjectId)} ${statLabel(entry.stat)} ${percentText(entry.percent)} for ${seconds(entry.durationSeconds)}${times(entry.count)}`;
    case "status":
      return `${name(entry.subjectId)} is ${statusVerb(entry.status)} by ${owned(entry.actorId, entry.skill)} for ${seconds(entry.durationSeconds)}${times(entry.count)}`;
    case "shield":
      return `${owned(entry.actorId, entry.skill)} shields ${name(entry.subjectId)} for ${count(entry.amount)}`;
    case "cleanse":
      return `${owned(entry.actorId, entry.skill)} cleanses ${count(entry.count)} effects from ${name(entry.subjectId)}`;
    case "heal":
      return `${name(entry.subjectId)} recovers ${count(entry.restored)} troops from ${owned(entry.actorId, entry.skill)}`;
    case "rage":
      return `${name(entry.subjectId)} gains ${count(entry.amount)} Rage from ${owned(entry.actorId, entry.skill)}`;
    case "rageDrain":
      return `${name(entry.subjectId)} loses ${count(entry.amount)} Rage to ${owned(entry.actorId, entry.skill)}`;
    case "flank":
      return `${owned(entry.actorId, entry.skill)} strikes ${name(entry.subjectId)} from the flank`;
    case "momentum":
      if (entry.reason === "melee")
        return `${owned(entry.actorId, entry.skill)} is broken by melee (${count(entry.stacks)} stacks)`;
      if (entry.reason === "turn")
        return `${owned(entry.actorId, entry.skill)} falls to ${count(entry.stacks)} ${entry.stacks === 1 ? "stack" : "stacks"} on a hard turn`;
      if (entry.reason === "halt")
        return `${owned(entry.actorId, entry.skill)} is lost as the army halts`;
      if (entry.reason === "charge")
        return `${owned(entry.actorId, entry.skill)} is spent on the charge (${count(entry.stacks)} stacks)`;
      return `${owned(entry.actorId, entry.skill)} builds to ${count(entry.stacks)} ${entry.stacks === 1 ? "stack" : "stacks"}`;
    case "charge":
      return `${owned(entry.actorId, entry.skill)} charges through ${name(entry.subjectId)}`;
    case "activate":
      return `${owned(entry.actorId, entry.skill)} activates: ${entry.bonuses
        .map(
          (bonus) => `${statLabel(bonus.stat)} ${percentText(bonus.percent)}`,
        )
        .join(", ")}`;
    case "deactivate":
      return `${owned(entry.actorId, entry.skill)} fades`;
    case "critWindow":
      return `${owned(entry.actorId, entry.skill)} makes their casts critical for ${seconds(entry.durationSeconds)}`;
    case "lifecycle":
      return `${name(entry.actorId)} ${lifecycleText(entry.event)}`;
    case "melee":
      return entry.engaged
        ? `${name(entry.actorId)} is locked in close combat: Movement Speed ${percentText(-meleePenaltyPercent())}`
        : `${name(entry.actorId)} breaks out of close combat`;
    case "formation":
      if (entry.change === "formed")
        return `${name(entry.actorId)} forms a ${statLabel(entry.formation)}`;
      if (entry.change === "interrupted")
        return `${name(entry.actorId)}'s ${statLabel(entry.formation)} is interrupted by the attack`;
      return `${name(entry.actorId)} breaks its ${statLabel(entry.formation)}`;
    case "breakOff":
      return `${name(entry.actorId)} breaks off from ${name(entry.subjectId)}`;
    case "interrupted":
      return `${owned(entry.actorId, entry.skill)} is interrupted (${entry.reason})`;
    case "suppressed":
      return `${name(entry.actorId)} cannot attack (${entry.reason})`;
    case "pursue":
      return `${name(entry.actorId)} pursues ${name(entry.subjectId)}`;
    case "expired": {
      const expiry = entry.expiry;
      if (expiry.kind === "status")
        return `${name(entry.actorId)} is no longer ${statusVerb(expiry.status)}`;
      if (expiry.kind === "shield")
        return `${name(entry.actorId)}'s shield fades`;
      return `${name(entry.actorId)}'s ${statLabel(expiry.stat)} ${percentText(expiry.percent)} from ${skillLink(expiry.skill)} wears off`;
    }
    case "damage": {
      const from = entry.skill
        ? owned(entry.actorId, entry.skill)
        : name(entry.actorId);
      const outcomes: string[] = [];
      if (entry.crits > 0)
        outcomes.push(
          `${count(entry.crits)} ${entry.crits === 1 ? "crit" : "crits"}`,
        );
      if (entry.dodged > 0) outcomes.push(`${count(entry.dodged)} dodged`);
      if (entry.blocked > 0) outcomes.push(`${count(entry.blocked)} blocked`);
      if (entry.absorbed >= 1)
        outcomes.push(`${count(entry.absorbed)} absorbed`);
      const detail = outcomes.length > 0 ? ` (${outcomes.join(", ")})` : "";
      const losses =
        entry.killed + entry.wounded > 0
          ? `, lost ${count(entry.killed)} killed / ${count(entry.wounded)} wounded`
          : "";
      return `${name(entry.subjectId)} suffered ${count(entry.damage)} ${damageTypeLabel(entry.damageType, entry.dot)} Damage from ${from}${detail}${losses} (${count(entry.remaining)} remaining)`;
    }
  }
}

function involvedArmies(
  chronicle: BattleChronicle,
  viewer: ChronicleViewer,
): Set<string> {
  const involved = new Set<string>([viewer.armyId]);
  for (const entry of chronicle.entriesFor(viewer.armyId)) {
    involved.add(entry.actorId);
    if (entry.subjectId) involved.add(entry.subjectId);
  }
  return involved;
}

export function renderChronicle(
  chronicle: BattleChronicle,
  viewer: ChronicleViewer,
): string[] {
  const lines: string[] = [];
  let currentSecond = -1;
  for (const entry of chronicle.entriesFor(viewer.armyId)) {
    if (entry.second !== currentSecond) {
      currentSecond = entry.second;
      lines.push(paint(clock(entry.second), COLOR_TIME));
    }
    lines.push(`  ${describe(entry, viewer)}`);
  }
  return lines;
}

export function renderPreparations(
  chronicle: BattleChronicle,
  viewer: ChronicleViewer,
): string[] {
  const involved = involvedArmies(chronicle, viewer);
  const lines: string[] = [];
  for (const preparation of chronicle.preparations) {
    if (!involved.has(preparation.armyId)) continue;
    const color = viewer.isEnemy(preparation.armyId) ? COLOR_FOE : COLOR_FRIEND;
    for (const bonus of preparation.bonuses)
      lines.push(
        `  ${paint(viewer.nameOf(preparation.armyId), color)}'s ${skillLink(bonus.skill)}: ${statLabel(bonus.stat)} ${percentText(bonus.percent)}`,
      );
  }
  return lines;
}

export function referencedSkills(
  chronicle: BattleChronicle,
  viewer: ChronicleViewer,
): ChronicleSkill[] {
  const byKey = new Map<string, ChronicleSkill>();
  for (const entry of chronicle.entriesFor(viewer.armyId))
    if (entry.skill) byKey.set(skillLinkKey(entry.skill), entry.skill);
  const involved = involvedArmies(chronicle, viewer);
  for (const preparation of chronicle.preparations) {
    if (!involved.has(preparation.armyId)) continue;
    for (const bonus of preparation.bonuses)
      byKey.set(skillLinkKey(bonus.skill), bonus.skill);
  }
  return [...byKey.values()];
}

export function paintArmyName(viewer: ChronicleViewer, armyId: string): string {
  return paint(
    viewer.nameOf(armyId),
    viewer.isEnemy(armyId) ? COLOR_FOE : COLOR_FRIEND,
  );
}

export function paintCount(value: number): string {
  return count(value);
}
