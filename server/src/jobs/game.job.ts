import { db } from "../db/index.js";
import { kingdoms, buildings } from "../db/schema.js";
import { lte, eq, and } from "drizzle-orm";
import {
  BASE_PRODUCTION,
  BUILDING_PRODUCTION,
} from "../config/building-production.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { buildResourceSnapshot } from "../services/resource-snapshot.js";
import { accrueManyKingdomResources } from "../services/resource-accrual.js";

export async function runResourceGenerationJob() {
  const onlineKingdomIds = roomRegistry.getOnlineKingdomIds();
  if (onlineKingdomIds.length === 0) {
    console.log("[ResourceJob] No players online — nothing to tick");
    return;
  }

  const updatedKingdoms = await accrueManyKingdomResources(
    db,
    onlineKingdomIds,
  );

  for (const kingdom of updatedKingdoms) {
    roomRegistry.sendKingdomResources(
      kingdom.playerId,
      buildResourceSnapshot(kingdom),
    );
  }

  console.log(
    `[ResourceJob] Ticked ${updatedKingdoms.length}/${onlineKingdomIds.length} online kingdoms`,
  );
}

export async function runBuildingCompletionJob() {
  const now = new Date();

  const finishedBuildings = await db
    .select()
    .from(buildings)
    .where(
      and(
        eq(buildings.isUpgrading, true),
        lte(buildings.upgradeFinishesAt, now),
      ),
    );

  if (finishedBuildings.length === 0) return;

  console.log(`[BuildingJob] Completing ${finishedBuildings.length} buildings`);

  for (const building of finishedBuildings) {
    await completeBuilding(building, now);
  }
}

async function completeBuilding(
  building: typeof buildings.$inferSelect,
  now: Date,
): Promise<number> {
  const newLevel = building.level + 1;

  await db
    .update(buildings)
    .set({
      level: newLevel,
      isUpgrading: false,
      upgradeStartedAt: null,
      upgradeFinishesAt: null,
      updatedAt: now,
    })
    .where(eq(buildings.id, building.id));

  const kingdom = await recalculateProductionRates(building.kingdomId);

  if (kingdom) {
    roomRegistry.sendPlayerNotification(kingdom.playerId, "building_done", {
      buildingId: building.id,
      buildingType: building.type,
      newLevel,
    });
  }

  return newLevel;
}

export async function recalculateProductionRates(kingdomId: string) {
  const kingdomBuildings = await db
    .select()
    .from(buildings)
    .where(eq(buildings.kingdomId, kingdomId));

  let foodPerHour = BASE_PRODUCTION.foodPerHour;
  let woodPerHour = BASE_PRODUCTION.woodPerHour;
  let stonePerHour = BASE_PRODUCTION.stonePerHour;
  let ironPerHour = BASE_PRODUCTION.ironPerHour;
  let goldPerHour = BASE_PRODUCTION.goldPerHour;

  for (const building of kingdomBuildings) {
    const stats = BUILDING_PRODUCTION[building.type]?.[building.level];
    if (!stats) continue;

    if (stats.foodPerHour) foodPerHour += stats.foodPerHour;
    if (stats.woodPerHour) woodPerHour += stats.woodPerHour;
    if (stats.stonePerHour) stonePerHour += stats.stonePerHour;
    if (stats.ironPerHour) ironPerHour += stats.ironPerHour;
    if (stats.goldPerHour) goldPerHour += stats.goldPerHour;
  }

  const [updated] = await db
    .update(kingdoms)
    .set({
      foodPerHour,
      woodPerHour,
      stonePerHour,
      ironPerHour,
      goldPerHour,
      updatedAt: new Date(),
    })
    .where(eq(kingdoms.id, kingdomId))
    .returning();

  if (updated) {
    roomRegistry.sendKingdomResources(
      updated.playerId,
      buildResourceSnapshot(updated),
    );
  }

  return updated;
}

export async function runBuildingCompletionJobForBuilding(buildingId: string) {
  const building = await db.query.buildings.findFirst({
    where: eq(buildings.id, buildingId),
  });

  if (!building || !building.isUpgrading) return;

  const newLevel = await completeBuilding(building, new Date());

  console.log(
    `[BuildingJob] Building ${buildingId} upgraded to level ${newLevel}`,
  );
}
