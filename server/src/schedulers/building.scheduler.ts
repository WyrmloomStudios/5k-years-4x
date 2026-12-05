import { runBuildingCompletionJobForBuilding } from "../jobs/game.job.js";
import { db } from "../db/index.js";
import { buildings } from "../db/schema.js";
import { eq } from "drizzle-orm";

const scheduledJobs = new Map<string, NodeJS.Timeout>();

export function scheduleBuildingCompletion(
  buildingId: string,
  finishesAt: Date,
) {
  const delay = Math.max(finishesAt.getTime() - Date.now(), 0);

  const timeout = setTimeout(async () => {
    await runBuildingCompletionJobForBuilding(buildingId);
    scheduledJobs.delete(buildingId);
  }, delay);

  scheduledJobs.set(buildingId, timeout);
  console.log(
    `[BuildingScheduler] Building ${buildingId} completes in ${Math.round(delay / 1000)}s`,
  );
}

export function cancelBuildingSchedule(buildingId: string) {
  const timeout = scheduledJobs.get(buildingId);
  if (timeout) {
    clearTimeout(timeout);
    scheduledJobs.delete(buildingId);
  }
}

export async function rescheduleAllPendingBuildings() {
  const pending = await db
    .select()
    .from(buildings)
    .where(eq(buildings.isUpgrading, true));

  console.log(
    `[BuildingScheduler] Rescheduling ${pending.length} pending upgrades`,
  );

  for (const building of pending) {
    if (building.upgradeFinishesAt) {
      scheduleBuildingCompletion(
        building.id,
        new Date(building.upgradeFinishesAt),
      );
    }
  }
}
