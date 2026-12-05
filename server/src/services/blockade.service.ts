import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { marches } from "../db/schema.js";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import {
  BLOCKADE_CHARGE_STOP_SHARE,
  BLOCKADE_ZONE_RADIUS_MULTIPLIER,
  FOLLOW_TICK_INTERVAL_MS,
} from "../config/march.config.js";
import { loadMarchTroops } from "../db/march-troop.helpers.js";
import { roomRegistry } from "../registry/room.registry.js";
import { cancelMarchSchedule } from "../schedulers/march.scheduler.js";
import { engageMarchWithMarch } from "./battle.service.js";
import { MarchService } from "./march.service.js";
import { allianceIdsOfKingdoms } from "./alliance-relations.js";
import {
  breakOnPikes,
  isFormedWedge,
  pikesFaceCharge,
} from "./wedge.service.js";

export interface Point {
  x: number;
  y: number;
}

export function segmentCircleEntry(
  start: Point,
  end: Point,
  center: Point,
  radius: number,
): Point | null {
  const startDx = start.x - center.x;
  const startDy = start.y - center.y;
  if (startDx * startDx + startDy * startDy <= radius * radius) return start;

  const dirX = end.x - start.x;
  const dirY = end.y - start.y;
  const segLengthSq = dirX * dirX + dirY * dirY;
  if (segLengthSq === 0) return null;

  const b = 2 * (startDx * dirX + startDy * dirY);
  const c = startDx * startDx + startDy * startDy - radius * radius;
  const discriminant = b * b - 4 * segLengthSq * c;
  if (discriminant < 0) return null;

  const entryT = (-b - Math.sqrt(discriminant)) / (2 * segLengthSq);
  if (entryT < 0 || entryT > 1) return null;

  return { x: start.x + dirX * entryT, y: start.y + dirY * entryT };
}

const chargeExpiryByMarchId = new Map<string, number>();

export function applyMarchCharge(
  marchId: string,
  durationSeconds: number,
): void {
  const expiresAt = Date.now() + durationSeconds * 1000;
  const existing = chargeExpiryByMarchId.get(marchId) ?? 0;
  chargeExpiryByMarchId.set(marchId, Math.max(existing, expiresAt));
}

export function hasActiveCharge(marchId: string, now: number): boolean {
  const expiresAt = chargeExpiryByMarchId.get(marchId);
  if (expiresAt === undefined) return false;
  if (expiresAt <= now) {
    chargeExpiryByMarchId.delete(marchId);
    return false;
  }
  return true;
}

export function clearMarchCharge(marchId: string): void {
  chargeExpiryByMarchId.delete(marchId);
}

interface TroopTypeCount {
  type: string;
  count: number;
}

export function blockadeStopsCharge(
  blockadeTroops: TroopTypeCount[],
  chargerTroops: TroopTypeCount[],
): boolean {
  const chargerTotalByType = new Map<string, number>();
  for (const troop of chargerTroops) {
    if (troop.count <= 0) continue;
    chargerTotalByType.set(
      troop.type,
      (chargerTotalByType.get(troop.type) ?? 0) + troop.count,
    );
  }
  let dominantType: string | null = null;
  let dominantCount = 0;
  for (const [type, count] of chargerTotalByType) {
    if (count > dominantCount) {
      dominantType = type;
      dominantCount = count;
    }
  }
  if (!dominantType) return true;

  let wallTotal = 0;
  let counteringTotal = 0;
  for (const troop of blockadeTroops) {
    if (troop.count <= 0) continue;
    wallTotal += troop.count;
    const counterTable = BATTLE_CONFIG.COUNTER_DAMAGE_MULTIPLIERS[troop.type];
    if ((counterTable?.[dominantType] ?? 1) > 1) counteringTotal += troop.count;
  }
  if (wallTotal <= 0) return false;

  return counteringTotal / wallTotal >= BLOCKADE_CHARGE_STOP_SHARE;
}

interface BlockadeZone {
  marchId: string;
  kingdomId: string;
  center: Point;
  radius: number;
}

export async function runBlockadeTick(
  nowMs: number = Date.now(),
): Promise<void> {
  const blockaders = await db
    .select()
    .from(marches)
    .where(
      and(
        eq(marches.stance, "blockade"),
        inArray(marches.status, ["holding", "battling"]),
      ),
    );
  if (blockaders.length === 0) return;

  const movers = await db
    .select()
    .from(marches)
    .where(eq(marches.status, "marching"));
  if (movers.length === 0) return;

  const allianceIdByKingdomId = await allianceIdsOfKingdoms(db, [
    ...blockaders.map((blockader) => blockader.attackerKingdomId),
    ...movers.map((mover) => mover.attackerKingdomId),
  ]);

  const blockaderById = new Map(
    blockaders.map((blockader) => [blockader.id, blockader]),
  );
  const zones: BlockadeZone[] = blockaders.map((blockader) => ({
    marchId: blockader.id,
    kingdomId: blockader.attackerKingdomId,
    center: { x: blockader.endX, y: blockader.endY },
    radius: blockader.standoffRadius * BLOCKADE_ZONE_RADIUS_MULTIPLIER,
  }));

  for (const mover of movers) {
    const previousPosition = MarchService.computeCurrentPosition(
      mover,
      nowMs - FOLLOW_TICK_INTERVAL_MS,
    );
    const currentPosition = MarchService.computeCurrentPosition(mover, nowMs);

    const moverAllianceId = allianceIdByKingdomId.get(mover.attackerKingdomId);
    for (const zone of zones) {
      if (zone.kingdomId === mover.attackerKingdomId) continue;
      if (zone.marchId === mover.id) continue;
      if (
        moverAllianceId &&
        allianceIdByKingdomId.get(zone.kingdomId) === moverAllianceId
      ) {
        continue;
      }

      const entryPoint = segmentCircleEntry(
        previousPosition,
        currentPosition,
        zone.center,
        zone.radius,
      );
      if (!entryPoint) continue;

      if (isFormedWedge(mover, nowMs)) {
        const wall = blockaderById.get(zone.marchId)!;
        if (pikesFaceCharge(wall, zone.center, entryPoint, nowMs)) {
          await breakOnPikes(mover, wall, entryPoint, nowMs);
          break;
        }
        continue;
      }

      if (hasActiveCharge(mover.id, nowMs)) {
        const [wallTroops, chargerTroops] = await Promise.all([
          loadMarchTroops(db, zone.marchId),
          loadMarchTroops(db, mover.id),
        ]);
        if (!blockadeStopsCharge(wallTroops, chargerTroops)) continue;
      }

      const intercepted = await interceptMarch(mover, entryPoint, nowMs);
      if (!intercepted) break;
      await engageMarchWithMarch({
        attackerMarchId: mover.id,
        defenderMarchId: zone.marchId,
      });

      console.log(
        `[Blockade] march ${mover.id} intercepted by wall ${zone.marchId} ` +
          `at (${entryPoint.x.toFixed(2)}, ${entryPoint.y.toFixed(2)})`,
      );
      break;
    }
  }
}

export async function interceptMarch(
  mover: typeof marches.$inferSelect,
  at: Point,
  nowMs: number,
): Promise<boolean> {
  const now = new Date(nowMs);
  const stopped = await db
    .update(marches)
    .set({
      followMarchId: null,
      targetNpcId: null,
      startX: at.x,
      startY: at.y,
      endX: at.x,
      endY: at.y,
      pathPoints: null,
      status: "holding",
      departedAt: now,
      arrivesAt: now,
      returnsAt: null,
    })
    .where(MarchService.unchangedSince(mover, ["marching"]))
    .returning({ id: marches.id });
  if (stopped.length === 0) return false;

  cancelMarchSchedule(mover.id);

  roomRegistry.broadcastMarchMoved({
    id: mover.id,
    attackerKingdomId: mover.attackerKingdomId,
    targetKingdomId: null,
    status: "holding",
    startX: at.x,
    startY: at.y,
    endX: at.x,
    endY: at.y,
    pathPoints: null,
    standoffRadius: mover.standoffRadius,
    departedAt: now,
    arrivesAt: now,
    returnsAt: null,
  });
  return true;
}
