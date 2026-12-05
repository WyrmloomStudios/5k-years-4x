import { and, between, eq, inArray, ne } from "drizzle-orm";
import { db } from "../db/index.js";
import { marches, npcs } from "../db/schema.js";
import {
  FORMATIONS,
  WEDGE_FORMATION,
  stopsCharges,
  type FormationKey,
} from "../config/formation.config.js";
import {
  COMBAT_CONTACT_TOLERANCE,
  FOLLOW_TICK_INTERVAL_MS,
  WEDGE_MIN_SWEEP,
  WEDGE_OVERRUN_DISTANCE,
} from "../config/march.config.js";
import { NPC_LEASH_RADIUS } from "../config/npc.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { allianceIdsOfKingdoms } from "./alliance-relations.js";
import {
  engageMarchWithMarch,
  engageMarchWithNpc,
  findBattleIdByParticipant,
  liveNpcPosition,
  outsideFrontArc,
} from "./battle.service.js";
import {
  interceptMarch,
  segmentCircleEntry,
  type Point,
} from "./blockade.service.js";
import { chargeReady } from "./combat-speed.js";
import {
  CLEAR_FORMATION,
  effectiveFormation,
  formationWire,
} from "./formation-state.js";
import { MarchService } from "./march.service.js";

type MarchRow = typeof marches.$inferSelect;

const STRIKABLE_MARCH_STATUSES = [
  "marching",
  "holding",
  "battling",
  "sieging",
  "returning",
  "broken",
] as const;

type ChargeContact =
  | {
      kind: "march";
      row: MarchRow;
      position: Point;
      entry: Point;
      travelled: number;
    }
  | {
      kind: "npc";
      npcId: string;
      standoffRadius: number;
      position: Point;
      entry: Point;
      travelled: number;
    };

export function isFormedWedge(
  march: Pick<
    MarchRow,
    "formation" | "formationPhase" | "formationPhaseEndsAt" | "formationFacing"
  >,
  nowMs: number,
): boolean {
  const formation = effectiveFormation(march, nowMs);
  return formation.key === WEDGE_FORMATION && formation.phase === "formed";
}

export function pikesFaceCharge(
  defender: Pick<
    MarchRow,
    "formation" | "formationPhase" | "formationPhaseEndsAt" | "formationFacing"
  >,
  defenderPosition: Point,
  chargerPosition: Point,
  nowMs: number,
): boolean {
  const formation = effectiveFormation(defender, nowMs);
  if (formation.phase !== "formed" || !stopsCharges(formation.key))
    return false;
  const rule = FORMATIONS[formation.key as FormationKey];
  return !outsideFrontArc(
    defender.formationFacing,
    defenderPosition,
    chargerPosition,
    rule.frontArcDegrees,
  );
}

const lastSeenByWedgeId = new Map<string, Point>();

export async function runWedgeTick(nowMs: number = Date.now()): Promise<void> {
  const wedges = (
    await db
      .select()
      .from(marches)
      .where(
        and(
          inArray(marches.status, ["marching", "holding"]),
          eq(marches.formation, WEDGE_FORMATION),
        ),
      )
  ).filter((wedge) => isFormedWedge(wedge, nowMs));

  const sweeps = new Map<string, { from: Point; to: Point }>();
  for (const wedge of wedges) {
    const to = MarchService.computeCurrentPosition(wedge, nowMs);
    const from =
      lastSeenByWedgeId.get(wedge.id) ??
      MarchService.computeCurrentPosition(
        wedge,
        nowMs - FOLLOW_TICK_INTERVAL_MS,
      );
    sweeps.set(wedge.id, { from, to });
  }
  lastSeenByWedgeId.clear();
  for (const [wedgeId, sweep] of sweeps)
    lastSeenByWedgeId.set(wedgeId, sweep.to);

  const sweeping = wedges.filter((wedge) => {
    const sweep = sweeps.get(wedge.id)!;
    return (
      Math.hypot(sweep.to.x - sweep.from.x, sweep.to.y - sweep.from.y) >
        WEDGE_MIN_SWEEP && !findBattleIdByParticipant(wedge.id)
    );
  });
  if (sweeping.length === 0) return;

  const marchTargets = await db
    .select()
    .from(marches)
    .where(inArray(marches.status, [...STRIKABLE_MARCH_STATUSES]));
  const allianceIdByKingdomId = await allianceIdsOfKingdoms(db, [
    ...new Set(marchTargets.map((march) => march.attackerKingdomId)),
  ]);

  for (const wedge of sweeping) {
    const ready = chargeReady(wedge.id, nowMs);
    const contact = await firstContact(
      wedge,
      sweeps.get(wedge.id)!,
      marchTargets,
      allianceIdByKingdomId,
      ready,
      nowMs,
    );
    if (contact) await resolveContact(wedge, contact, ready, nowMs);
  }
}

async function firstContact(
  wedge: MarchRow,
  sweep: { from: Point; to: Point },
  marchTargets: MarchRow[],
  allianceIdByKingdomId: Map<string, string>,
  ready: boolean,
  nowMs: number,
): Promise<ChargeContact | null> {
  const { from, to } = sweep;
  const wedgeAllianceId = allianceIdByKingdomId.get(wedge.attackerKingdomId);
  let best: ChargeContact | null = null;

  const consider = (contact: ChargeContact) => {
    if (!best || contact.travelled < best.travelled) best = contact;
  };

  for (const target of marchTargets) {
    if (target.id === wedge.id) continue;
    if (target.attackerKingdomId === wedge.attackerKingdomId) continue;
    if (
      wedgeAllianceId &&
      allianceIdByKingdomId.get(target.attackerKingdomId) === wedgeAllianceId
    )
      continue;
    const position = MarchService.computeCurrentPosition(target, nowMs);
    const entry = segmentCircleEntry(
      from,
      to,
      position,
      wedge.standoffRadius + target.standoffRadius + COMBAT_CONTACT_TOLERANCE,
    );
    if (!entry) continue;
    if (!ready && !pikesFaceCharge(target, position, entry, nowMs)) continue;
    consider({
      kind: "march",
      row: target,
      position,
      entry,
      travelled: Math.hypot(entry.x - from.x, entry.y - from.y),
    });
  }

  const reach =
    wedge.standoffRadius + COMBAT_CONTACT_TOLERANCE + MAX_NPC_STANDOFF_RADIUS;
  const nearby = await db
    .select({
      id: npcs.id,
      mapX: npcs.mapX,
      mapY: npcs.mapY,
      standoffRadius: npcs.standoffRadius,
    })
    .from(npcs)
    .where(
      and(
        ne(npcs.status, "defeated"),
        between(
          npcs.mapX,
          Math.floor(Math.min(from.x, to.x) - reach),
          Math.ceil(Math.max(from.x, to.x) + reach),
        ),
        between(
          npcs.mapY,
          Math.floor(Math.min(from.y, to.y) - reach),
          Math.ceil(Math.max(from.y, to.y) + reach),
        ),
      ),
    );
  if (!ready) return best;
  for (const npc of nearby) {
    const position = liveNpcPosition(npc.id) ?? { x: npc.mapX, y: npc.mapY };
    const entry = segmentCircleEntry(
      from,
      to,
      position,
      wedge.standoffRadius + npc.standoffRadius + COMBAT_CONTACT_TOLERANCE,
    );
    if (!entry) continue;
    consider({
      kind: "npc",
      npcId: npc.id,
      standoffRadius: npc.standoffRadius,
      position,
      entry,
      travelled: Math.hypot(entry.x - from.x, entry.y - from.y),
    });
  }

  return best;
}

const MAX_NPC_STANDOFF_RADIUS = 4;

async function resolveContact(
  wedge: MarchRow,
  contact: ChargeContact,
  ready: boolean,
  nowMs: number,
): Promise<void> {
  if (
    contact.kind === "march" &&
    pikesFaceCharge(contact.row, contact.position, contact.entry, nowMs)
  ) {
    await breakOnPikes(wedge, contact.row, contact.entry, nowMs);
    return;
  }
  if (!ready) return;

  const targetRadius =
    contact.kind === "march"
      ? contact.row.standoffRadius
      : contact.standoffRadius;
  const lockedOn =
    (contact.kind === "march" && wedge.followMarchId === contact.row.id) ||
    (contact.kind === "npc" && wedge.targetNpcId === contact.npcId);
  const endsAtTarget =
    Math.hypot(
      wedge.endX - contact.position.x,
      wedge.endY - contact.position.y,
    ) <=
    wedge.standoffRadius + targetRadius + COMBAT_CONTACT_TOLERANCE * 2;
  if (lockedOn || endsAtTarget) {
    const overran = await new MarchService(db).overrunTarget(
      wedge,
      contact.position,
      nowMs,
      contact.kind === "npc"
        ? NPC_LEASH_RADIUS + WEDGE_OVERRUN_DISTANCE
        : WEDGE_OVERRUN_DISTANCE,
    );
    if (!overran) return;
  }

  if (contact.kind === "march") {
    await engageMarchWithMarch({
      attackerMarchId: wedge.id,
      defenderMarchId: contact.row.id,
      chargeFrom: contact.entry,
    });
  } else {
    await engageMarchWithNpc({
      marchId: wedge.id,
      npcId: contact.npcId,
      chargeFrom: contact.entry,
    });
  }
}

export async function breakOnPikes(
  wedge: MarchRow,
  wall: MarchRow,
  at: Point,
  nowMs: number,
): Promise<void> {
  if (!(await interceptMarch(wedge, at, nowMs))) return;
  const [broken] = await db
    .update(marches)
    .set({ ...CLEAR_FORMATION })
    .where(eq(marches.id, wedge.id))
    .returning();
  if (broken)
    roomRegistry.broadcastMarchFormationChanged(
      broken.id,
      formationWire(broken),
    );
  await engageMarchWithMarch({
    attackerMarchId: wedge.id,
    defenderMarchId: wall.id,
  });
}
