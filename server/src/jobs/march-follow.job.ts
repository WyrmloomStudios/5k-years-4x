import { db } from "../db/index.js";
import { marches, npcs } from "../db/schema.js";
import { eq, isNotNull, isNull, inArray, and, or, sql } from "drizzle-orm";
import {
  COMBAT_CONTACT_TOLERANCE,
  FOLLOW_TICK_INTERVAL_MS,
  MIN_TRAVEL_SECONDS,
} from "../config/march.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  cancelMarchSchedule,
  scheduleMarchArrival,
} from "../schedulers/march.scheduler.js";
import { MarchService, type MarchStatus } from "../services/march.service.js";
import {
  chargeReady,
  combatSpeedMultiplier,
  samePace,
} from "../services/combat-speed.js";
import { MOVING_FORMATION_KEYS } from "../config/formation.config.js";
import { runBlockadeTick } from "../services/blockade.service.js";
import { isFormedWedge, runWedgeTick } from "../services/wedge.service.js";
import { handleNpcContact, handleOpenFieldContact } from "./combat.job.js";
import {
  liveNpcPosition,
  npcCleanupSettled,
} from "../services/battle.service.js";

let timer: NodeJS.Timeout | null = null;

let running = false;

export function startFollowTickLoop() {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runFollowTick()
      .catch((err) => console.error("[FollowTick] iteration failed", err))
      .then(() => runBlockadeTick())
      .catch((err) => console.error("[BlockadeTick] iteration failed", err))
      .then(() => runWedgeTick())
      .catch((err) => console.error("[WedgeTick] iteration failed", err))
      .finally(() => {
        running = false;
      });
  }, FOLLOW_TICK_INTERVAL_MS);
  console.log(`[FollowTick] Started (every ${FOLLOW_TICK_INTERVAL_MS}ms)`);
}

export function stopFollowTickLoop() {
  if (timer) clearInterval(timer);
  timer = null;
}

const REAIM_EPSILON = 0.25;

interface Reaim {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  departedAt: Date;
  arrivesAt: Date;
  previousDepartedAt: Date;
  paceMultiplier: number;
}

const CHASING_STATUSES: readonly MarchStatus[] = ["marching", "holding"];

export async function runFollowTick() {
  const chasers = await db
    .select()
    .from(marches)
    .where(
      and(
        or(isNotNull(marches.followMarchId), isNotNull(marches.targetNpcId)),
        inArray(marches.status, [...CHASING_STATUSES]),
      ),
    );

  if (chasers.length === 0) return;

  const marchTargetIds = Array.from(
    new Set(
      chasers
        .map((chaser) => chaser.followMarchId)
        .filter((id): id is string => !!id),
    ),
  );
  const npcTargetIds = Array.from(
    new Set(
      chasers
        .map((chaser) => chaser.targetNpcId)
        .filter((id): id is string => !!id),
    ),
  );
  const marchTargetRows = marchTargetIds.length
    ? await db.select().from(marches).where(inArray(marches.id, marchTargetIds))
    : [];
  const npcTargetRows = npcTargetIds.length
    ? await db.select().from(npcs).where(inArray(npcs.id, npcTargetIds))
    : [];
  const marchTargetById = new Map(
    marchTargetRows.map((target) => [target.id, target]),
  );
  const npcTargetById = new Map(
    npcTargetRows.map((target) => [target.id, target]),
  );

  const reaims: Reaim[] = [];

  for (const chaser of chasers) {
    const now = new Date();
    if (chaser.departedAt.getTime() > now.getTime()) continue;
    const isNpcChase = !!chaser.targetNpcId;

    let targetPos: { x: number; y: number } | null = null;
    let targetRadius = 0;
    let targetGone = false;
    let targetReturning = false;

    if (isNpcChase) {
      const npc = npcTargetById.get(chaser.targetNpcId!);
      if (!npc || npc.status === "defeated") {
        targetGone = true;
      } else {
        targetPos = liveNpcPosition(npc.id) ?? { x: npc.mapX, y: npc.mapY };
        targetRadius = npc.standoffRadius;
        targetReturning =
          npc.inTransitUntil !== null &&
          npc.inTransitUntil.getTime() > now.getTime();
      }
    } else {
      const target = marchTargetById.get(chaser.followMarchId!);
      if (
        !target ||
        target.status === "arrived" ||
        target.status === "garrisoned"
      ) {
        targetGone = true;
      } else {
        targetPos = MarchService.computeCurrentPosition(target);
        targetRadius = target.standoffRadius;
      }
    }

    if (targetGone || !targetPos) {
      await stopChase(chaser, now);
      continue;
    }

    const chaserPos = MarchService.computeCurrentPosition(chaser);

    const distance = Math.hypot(
      targetPos.x - chaserPos.x,
      targetPos.y - chaserPos.y,
    );

    const effectiveStandoff =
      chaser.standoffRadius + targetRadius + chaser.holdRange;

    if (distance <= effectiveStandoff + COMBAT_CONTACT_TOLERANCE) {
      if (targetReturning) continue;
      if (
        chaser.status === "marching" &&
        chaser.arrivesAt.getTime() > now.getTime() &&
        isFormedWedge(chaser, now.getTime()) &&
        chargeReady(chaser.id, now.getTime())
      )
        continue;
      const stopped = await stopChase(chaser, now, chaserPos);
      if (!stopped) continue;
      if (isNpcChase) {
        const attemptedAtMs = Date.now();
        const battleId = await handleNpcContact({
          attackerMarchId: chaser.id,
          attackerKingdomId: chaser.attackerKingdomId,
          npcId: chaser.targetNpcId!,
          contactX: chaserPos.x,
          contactY: chaserPos.y,
        });
        if (!battleId)
          await resumeChaseIfNpcReturning(
            chaser,
            now,
            chaser.targetNpcId!,
            attemptedAtMs,
          );
      } else {
        const target = marchTargetById.get(chaser.followMarchId!)!;
        await handleOpenFieldContact({
          attackerMarchId: chaser.id,
          defenderMarchId: target.id,
          attackerKingdomId: chaser.attackerKingdomId,
          defenderKingdomId: target.attackerKingdomId,
          contactX: chaserPos.x,
          contactY: chaserPos.y,
        });
      }
      continue;
    }

    const aim = MarchService.applyStandoff(
      chaserPos,
      targetPos,
      effectiveStandoff,
    );
    const aimDistance = Math.hypot(aim.x - chaserPos.x, aim.y - chaserPos.y);

    const aimDrift = Math.hypot(aim.x - chaser.endX, aim.y - chaser.endY);
    if (aimDrift < REAIM_EPSILON && chaser.status === "marching") continue;

    const { speed, multiplier: paceMultiplier } = MarchService.paceOf(chaser);
    const travelSeconds = Math.max(MIN_TRAVEL_SECONDS, aimDistance / speed);
    const arrivesAt = new Date(now.getTime() + travelSeconds * 1000);

    reaims.push({
      id: chaser.id,
      startX: chaserPos.x,
      startY: chaserPos.y,
      endX: aim.x,
      endY: aim.y,
      departedAt: now,
      arrivesAt,
      previousDepartedAt: chaser.departedAt,
      paceMultiplier,
    });
  }

  if (reaims.length === 0) return;

  const appliedIds = await applyReaims(reaims);

  for (const reaim of reaims) {
    if (!appliedIds.has(reaim.id)) continue;
    cancelMarchSchedule(reaim.id);
    scheduleMarchArrival(reaim.id, reaim.arrivesAt);

    roomRegistry.broadcastMarchReaimed({
      id: reaim.id,
      status: "marching",
      startX: reaim.startX,
      startY: reaim.startY,
      endX: reaim.endX,
      endY: reaim.endY,
      departedAt: reaim.departedAt,
      arrivesAt: reaim.arrivesAt,
    });
  }

  const marchService = new MarchService(db);
  for (const reaim of reaims) {
    if (!appliedIds.has(reaim.id)) continue;
    if (!samePace(reaim.paceMultiplier, combatSpeedMultiplier(reaim.id)))
      await marchService.ensurePace(reaim.id);
  }
}

async function applyReaims(reaims: Reaim[]): Promise<Set<string>> {
  const values = sql.join(
    reaims.map(
      (reaim) =>
        sql`(${reaim.id}::uuid, ${reaim.startX}::real, ${reaim.startY}::real, ${reaim.endX}::real, ${reaim.endY}::real, ${reaim.departedAt.toISOString()}::timestamp, ${reaim.arrivesAt.toISOString()}::timestamp, ${reaim.previousDepartedAt.toISOString()}::timestamp, ${reaim.paceMultiplier}::real)`,
    ),
    sql`, `,
  );

  const movingFormations = sql.join(
    MOVING_FORMATION_KEYS.map((key) => sql`${key}`),
    sql`, `,
  );
  const result = await db.execute<{ id: string }>(sql`
    UPDATE marches AS m SET
      start_x = v.start_x,
      start_y = v.start_y,
      end_x = v.end_x,
      end_y = v.end_y,
      path_points = NULL,
      status = 'marching',
      stance = 'normal',
      formation = CASE WHEN m.formation IN (${movingFormations}) THEN m.formation ELSE 'none' END,
      formation_phase = CASE WHEN m.formation IN (${movingFormations}) THEN m.formation_phase ELSE 'none' END,
      formation_phase_ends_at = CASE WHEN m.formation IN (${movingFormations}) THEN m.formation_phase_ends_at ELSE NULL END,
      departed_at = v.departed_at,
      arrives_at = v.arrives_at,
      returns_at = NULL,
      pace_multiplier = v.pace_multiplier,
      paced_leg_departed_at = v.departed_at
    FROM (VALUES ${values})
      AS v(id, start_x, start_y, end_x, end_y, departed_at, arrives_at, previous_departed_at, pace_multiplier)
    WHERE m.id = v.id
      AND m.status IN ('marching', 'holding')
      AND date_trunc('milliseconds', m.departed_at) = v.previous_departed_at
    RETURNING m.id
  `);
  return new Set(result.rows.map((row) => row.id));
}

async function resumeChaseIfNpcReturning(
  chaser: {
    id: string;
    formationPhase: string;
    formationPhaseEndsAt: Date | null;
  },
  stoppedAt: Date,
  npcId: string,
  attemptedAtMs: number,
): Promise<void> {
  await npcCleanupSettled(npcId);
  const [npc] = await db
    .select({ inTransitUntil: npcs.inTransitUntil })
    .from(npcs)
    .where(eq(npcs.id, npcId));
  if (!npc?.inTransitUntil || npc.inTransitUntil.getTime() <= attemptedAtMs)
    return;
  await db
    .update(marches)
    .set({ targetNpcId: npcId })
    .where(
      and(
        MarchService.unchangedSince(
          {
            id: chaser.id,
            departedAt: stoppedAt,
            formationPhase: chaser.formationPhase,
            formationPhaseEndsAt: chaser.formationPhaseEndsAt,
          },
          ["holding"],
        ),
        isNull(marches.targetNpcId),
        isNull(marches.followMarchId),
        isNull(marches.targetKingdomId),
      ),
    );
}

async function stopChase(
  chaser: {
    id: string;
    attackerKingdomId: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints: string | null;
    standoffRadius: number;
    departedAt: Date;
    arrivesAt: Date;
    status: string;
    speedUnitsPerSecond: number;
  },
  now: Date,
  knownPos?: { x: number; y: number },
): Promise<boolean> {
  const pos = knownPos ?? MarchService.computeCurrentPosition(chaser);

  const stopped = await db
    .update(marches)
    .set({
      followMarchId: null,
      targetNpcId: null,
      startX: pos.x,
      startY: pos.y,
      endX: pos.x,
      endY: pos.y,
      pathPoints: null,
      status: "holding",
      departedAt: now,
      arrivesAt: now,
      returnsAt: null,
    })
    .where(MarchService.unchangedSince(chaser, CHASING_STATUSES))
    .returning({ id: marches.id });
  if (stopped.length === 0) return false;

  cancelMarchSchedule(chaser.id);

  roomRegistry.broadcastMarchMoved({
    id: chaser.id,
    attackerKingdomId: chaser.attackerKingdomId,
    targetKingdomId: null,
    status: "holding",
    startX: pos.x,
    startY: pos.y,
    endX: pos.x,
    endY: pos.y,
    pathPoints: null,
    standoffRadius: chaser.standoffRadius,
    departedAt: now,
    arrivesAt: now,
    returnsAt: null,
  });
  return true;
}
