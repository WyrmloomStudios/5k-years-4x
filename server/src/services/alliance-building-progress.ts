import { eq, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  allianceBuildings,
  alliances,
  marches,
  marchTroops,
} from "../db/schema.js";
import {
  ALLIANCE_BUILDING_CONFIG,
  buildRatePerSecond,
} from "../config/alliance-building.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  cancelAllianceBuildingSchedule,
  scheduleAllianceBuildingCompletion,
} from "../schedulers/alliance-building.scheduler.js";
import type { AllianceBuildingWire } from "./alliance-building.types.js";

export type AllianceBuildingRow = typeof allianceBuildings.$inferSelect;

type Executor = Pick<DB, "select" | "update">;

export interface AllianceLabel {
  tag: string;
  name: string;
}

export function projectWorkDone(
  row: Pick<
    AllianceBuildingRow,
    "status" | "workRequired" | "workDone" | "workAccruedAt" | "garrisonTroops"
  >,
  atMs: number = Date.now(),
): number {
  if (row.status !== "constructing") return row.workDone;
  const elapsedSeconds = Math.max(0, atMs - row.workAccruedAt.getTime()) / 1000;
  return Math.min(
    row.workRequired,
    row.workDone + buildRatePerSecond(row.garrisonTroops) * elapsedSeconds,
  );
}

export function toAllianceBuildingWire(
  row: AllianceBuildingRow,
  alliance: AllianceLabel,
): AllianceBuildingWire {
  return {
    id: row.id,
    allianceId: row.allianceId,
    allianceTag: alliance.tag,
    allianceName: alliance.name,
    type: row.type,
    status: row.status,
    mapX: row.mapX,
    mapY: row.mapY,
    radius: row.radius,
    territoryRadius: ALLIANCE_BUILDING_CONFIG.FLAG_TERRITORY_RADIUS,
    workRequired: row.workRequired,
    workDone: row.workDone,
    workAccruedAt: row.workAccruedAt.toISOString(),
    ratePerSecond: buildRatePerSecond(row.garrisonTroops),
    garrisonTroops: row.garrisonTroops,
    garrisonMarches: row.garrisonMarches,
    completesAt: row.completesAt?.toISOString() ?? null,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    version: row.version,
  };
}

export async function foldAllianceBuilding(
  tx: Executor,
  buildingId: string,
): Promise<AllianceBuildingRow | null> {
  const [locked] = await tx
    .select({ id: allianceBuildings.id })
    .from(allianceBuildings)
    .where(eq(allianceBuildings.id, buildingId))
    .for("update");
  if (!locked) return null;

  const ratePerTroop = ALLIANCE_BUILDING_CONFIG.FLAG_BUILD_RATE_PER_TROOP;
  const garrisonTroops = sql<number>`(
    SELECT COALESCE(SUM(${marchTroops.count}), 0)::int
    FROM ${marches}
    INNER JOIN ${marchTroops} ON ${marchTroops.marchId} = ${marches.id}
    WHERE ${marches.targetAllianceBuildingId} = ${allianceBuildings.id}
      AND ${marches.status} = 'garrisoned'
  )`;
  const garrisonMarches = sql<number>`(
    SELECT COUNT(*)::int
    FROM ${marches}
    WHERE ${marches.targetAllianceBuildingId} = ${allianceBuildings.id}
      AND ${marches.status} = 'garrisoned'
  )`;
  const accruedWork = sql<number>`CASE
    WHEN ${allianceBuildings.status} = 'constructing' THEN LEAST(
      ${allianceBuildings.workRequired},
      ${allianceBuildings.workDone}
        + (1 + ${allianceBuildings.garrisonTroops} * ${ratePerTroop}::double precision)
          * GREATEST(0, EXTRACT(EPOCH FROM ((statement_timestamp() AT TIME ZONE 'UTC') - ${allianceBuildings.workAccruedAt})))
    )
    ELSE ${allianceBuildings.workDone}
  END`;

  const [folded] = await tx
    .update(allianceBuildings)
    .set({
      workDone: accruedWork,
      workAccruedAt: sql`(statement_timestamp() AT TIME ZONE 'UTC')`,
      garrisonTroops,
      garrisonMarches,
      version: sql`${allianceBuildings.version} + 1`,
    })
    .where(eq(allianceBuildings.id, buildingId))
    .returning();
  if (!folded) return null;
  if (folded.status !== "constructing") return folded;

  const remaining = folded.workRequired - folded.workDone;
  if (remaining <= 0) {
    const [built] = await tx
      .update(allianceBuildings)
      .set({
        status: "built",
        completedAt: folded.workAccruedAt,
        completesAt: null,
      })
      .where(eq(allianceBuildings.id, buildingId))
      .returning();
    return built ?? folded;
  }

  const completesAt = new Date(
    folded.workAccruedAt.getTime() +
      (remaining / buildRatePerSecond(folded.garrisonTroops)) * 1000,
  );
  const [projected] = await tx
    .update(allianceBuildings)
    .set({ completesAt })
    .where(eq(allianceBuildings.id, buildingId))
    .returning();
  return projected ?? folded;
}

export async function allianceLabelOf(
  db: DB,
  allianceId: string,
): Promise<AllianceLabel> {
  const [alliance] = await db
    .select({ tag: alliances.tag, name: alliances.name })
    .from(alliances)
    .where(eq(alliances.id, allianceId));
  return alliance ?? { tag: "", name: "" };
}

export async function publishAllianceBuilding(
  db: DB,
  row: AllianceBuildingRow,
): Promise<AllianceBuildingWire> {
  if (row.status === "constructing" && row.completesAt) {
    scheduleAllianceBuildingCompletion(row.id, row.completesAt);
  } else {
    cancelAllianceBuildingSchedule(row.id);
  }
  const wire = toAllianceBuildingWire(
    row,
    await allianceLabelOf(db, row.allianceId),
  );
  roomRegistry.broadcastAllianceBuildingChanged(wire);
  return wire;
}

export async function syncAllianceBuilding(
  db: DB,
  buildingId: string,
): Promise<AllianceBuildingWire | null> {
  const folded = await db.transaction((tx) =>
    foldAllianceBuilding(tx, buildingId),
  );
  if (!folded) return null;
  return publishAllianceBuilding(db, folded);
}
