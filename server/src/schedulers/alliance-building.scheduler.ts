import { and, eq, isNull, lt, ne, or } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  allianceBuildings,
  allianceMembers,
  kingdoms,
  marches,
} from "../db/schema.js";
import { syncAllianceBuilding } from "../services/alliance-building-progress.js";
import { MarchService } from "../services/march.service.js";

const RETRY_DELAY_MS = 10_000;

const scheduledCompletions = new Map<string, NodeJS.Timeout>();

export function scheduleAllianceBuildingCompletion(
  buildingId: string,
  completesAt: Date,
) {
  const existing = scheduledCompletions.get(buildingId);
  if (existing) clearTimeout(existing);

  const delay = Math.max(completesAt.getTime() - Date.now(), 0);
  const timeout = setTimeout(async () => {
    scheduledCompletions.delete(buildingId);
    try {
      await syncAllianceBuilding(db, buildingId);
    } catch (err) {
      console.error(
        `[AllianceBuildingScheduler] completion failed (${buildingId}):`,
        err,
      );
      scheduleAllianceBuildingCompletion(
        buildingId,
        new Date(Date.now() + RETRY_DELAY_MS),
      );
    }
  }, delay);
  scheduledCompletions.set(buildingId, timeout);
}

export function cancelAllianceBuildingSchedule(buildingId: string) {
  const existing = scheduledCompletions.get(buildingId);
  if (!existing) return;
  clearTimeout(existing);
  scheduledCompletions.delete(buildingId);
}

export async function rescheduleAllPendingAllianceBuildings() {
  const constructing = await db
    .select({ id: allianceBuildings.id })
    .from(allianceBuildings)
    .where(eq(allianceBuildings.status, "constructing"));
  console.log(
    `[AllianceBuildingScheduler] Refitting ${constructing.length} buildings under construction`,
  );
  for (const building of constructing) {
    await syncAllianceBuilding(db, building.id);
  }

  await recallOrphanedGarrisons();
}

async function recallOrphanedGarrisons() {
  const orphaned = await db
    .select({ id: marches.id })
    .from(marches)
    .leftJoin(
      allianceBuildings,
      eq(allianceBuildings.id, marches.targetAllianceBuildingId),
    )
    .innerJoin(kingdoms, eq(kingdoms.id, marches.attackerKingdomId))
    .leftJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
    .where(
      and(
        eq(marches.status, "garrisoned"),
        or(
          isNull(allianceBuildings.id),
          isNull(allianceMembers.allianceId),
          ne(allianceMembers.allianceId, allianceBuildings.allianceId),
        ),
      ),
    );
  const marchService = new MarchService(db);
  for (const march of orphaned) {
    await marchService.recallBuildMarch(march.id);
  }
}

const RECONCILE_INTERVAL_MS = 60_000;
const OVERDUE_GRACE_MS = 5_000;

export function startAllianceBuildingReconciliation() {
  setInterval(async () => {
    try {
      const overdue = await db
        .select({ id: allianceBuildings.id })
        .from(allianceBuildings)
        .where(
          and(
            eq(allianceBuildings.status, "constructing"),
            lt(
              allianceBuildings.completesAt,
              new Date(Date.now() - OVERDUE_GRACE_MS),
            ),
          ),
        );
      for (const building of overdue) {
        await syncAllianceBuilding(db, building.id);
      }
      await recallOrphanedGarrisons();
    } catch (err) {
      console.error("[AllianceBuildingScheduler] reconciliation failed:", err);
    }
  }, RECONCILE_INTERVAL_MS).unref();
}
