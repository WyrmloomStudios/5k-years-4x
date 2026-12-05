import { and, between, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { lockMapPlacement } from "./kingdom-placement.js";
import type { DB } from "../db/index.js";
import {
  allianceBuildings,
  allianceMembers,
  alliances,
  kingdoms,
  marches,
  marchTroops,
  nodes,
  npcs,
  players,
} from "../db/schema.js";
import { ALLIANCE_BUILDING_CONFIG } from "../config/alliance-building.config.js";
import { getRankDefinition } from "../db/seeds/alliance-ranks.seed.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  scheduleAllianceBuildingCompletion,
  cancelAllianceBuildingSchedule,
} from "../schedulers/alliance-building.scheduler.js";
import {
  syncAllianceBuilding,
  toAllianceBuildingWire,
  type AllianceBuildingRow,
  type AllianceLabel,
} from "./alliance-building-progress.js";
import type {
  AllianceBuildingGarrisonEntry,
  AllianceBuildingWire,
} from "./alliance-building.types.js";
import { MarchService } from "./march.service.js";
import type { ViewportBounds } from "./node.service.js";

export type AllianceBuildingType = AllianceBuildingRow["type"];

export interface PlaceAllianceBuildingInput {
  playerId: string;
  type: AllianceBuildingType;
  mapX: number;
  mapY: number;
}

export interface AllianceBuildingDetail {
  building: AllianceBuildingWire;
  garrison: AllianceBuildingGarrisonEntry[];
}

const BUILD_MARCH_STATUSES = ["marching", "garrisoned"] as const;

export class AllianceBuildingService {
  constructor(private readonly db: DB) {}

  async place(
    input: PlaceAllianceBuildingInput,
  ): Promise<AllianceBuildingWire> {
    const [allianceOf] = await this.db
      .select({ allianceId: allianceMembers.allianceId })
      .from(allianceMembers)
      .where(eq(allianceMembers.playerId, input.playerId))
      .limit(1);
    if (!allianceOf) throw new Error("NOT_IN_ALLIANCE");

    const config = ALLIANCE_BUILDING_CONFIG;
    const now = new Date();
    let row: AllianceBuildingRow | undefined;
    let label: AllianceLabel = { tag: "", name: "" };
    try {
      row = await this.db.transaction(async (tx) => {
        await tx
          .select({ id: alliances.id })
          .from(alliances)
          .where(eq(alliances.id, allianceOf.allianceId))
          .for("update");

        const [membership] = await tx
          .select({
            allianceId: allianceMembers.allianceId,
            rank: allianceMembers.rank,
            tag: alliances.tag,
            name: alliances.name,
          })
          .from(allianceMembers)
          .innerJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
          .where(
            and(
              eq(allianceMembers.playerId, input.playerId),
              eq(allianceMembers.allianceId, allianceOf.allianceId),
            ),
          )
          .limit(1);
        if (!membership) throw new Error("NOT_IN_ALLIANCE");
        if (!getRankDefinition(membership.rank).canBuild) {
          throw new Error("INSUFFICIENT_RANK");
        }
        label = membership;

        const existing = await tx
          .select({ status: allianceBuildings.status })
          .from(allianceBuildings)
          .where(eq(allianceBuildings.allianceId, membership.allianceId));
        if (existing.length >= config.MAX_FLAGS_PER_ALLIANCE) {
          throw new Error("BUILDING_LIMIT_REACHED");
        }
        const constructing = existing.filter(
          (building) => building.status === "constructing",
        ).length;
        if (constructing >= config.MAX_CONSTRUCTING_FLAGS_PER_ALLIANCE) {
          throw new Error("TOO_MANY_CONSTRUCTING");
        }

        await lockMapPlacement(tx);
        await this.assertClear(tx, input.mapX, input.mapY);
        await this.assertOutsideTerritory(tx, input.mapX, input.mapY);
        await this.assertConnected(
          tx,
          membership.allianceId,
          input.mapX,
          input.mapY,
        );

        const [inserted] = await tx
          .insert(allianceBuildings)
          .values({
            allianceId: membership.allianceId,
            type: input.type,
            status: "constructing",
            mapX: input.mapX,
            mapY: input.mapY,
            radius: config.FLAG_RADIUS,
            placedByPlayerId: input.playerId,
            workRequired: config.FLAG_BUILD_SECONDS,
            workDone: 0,
            workAccruedAt: now,
            completesAt: new Date(
              now.getTime() + config.FLAG_BUILD_SECONDS * 1000,
            ),
            startedAt: now,
          })
          .returning();
        return inserted;
      });
    } catch (err: any) {
      const code = err?.code ?? err?.cause?.code;
      if (code === "23505") throw new Error("POSITION_TAKEN");
      throw err;
    }
    if (!row) throw new Error("PLACE_FAILED");

    scheduleAllianceBuildingCompletion(row.id, row.completesAt!);
    const wire = toAllianceBuildingWire(row, label);
    roomRegistry.broadcastAllianceBuildingPlaced(wire);
    return wire;
  }

  private async assertClear(
    tx: Pick<DB, "select">,
    mapX: number,
    mapY: number,
  ): Promise<void> {
    const config = ALLIANCE_BUILDING_CONFIG;
    const reach = Math.max(
      config.FLAG_MIN_SPACING,
      config.FLAG_KINGDOM_CLEARANCE + config.FLAG_RADIUS,
    );
    const box = {
      minX: Math.floor(mapX - reach - 8),
      maxX: Math.ceil(mapX + reach + 8),
      minY: Math.floor(mapY - reach - 8),
      maxY: Math.ceil(mapY + reach + 8),
    };
    const within = (x: number, y: number, limit: number) =>
      Math.hypot(x - mapX, y - mapY) < limit;

    const nearbyKingdoms = await tx
      .select({ mapX: kingdoms.mapX, mapY: kingdoms.mapY })
      .from(kingdoms)
      .where(
        and(
          between(kingdoms.mapX, box.minX, box.maxX),
          between(kingdoms.mapY, box.minY, box.maxY),
        ),
      );
    for (const kingdom of nearbyKingdoms) {
      if (
        within(
          kingdom.mapX,
          kingdom.mapY,
          config.FLAG_KINGDOM_CLEARANCE + config.FLAG_RADIUS,
        )
      )
        throw new Error("TOO_CLOSE");
    }

    const nearbyBuildings = await tx
      .select({ mapX: allianceBuildings.mapX, mapY: allianceBuildings.mapY })
      .from(allianceBuildings)
      .where(
        and(
          between(allianceBuildings.mapX, box.minX, box.maxX),
          between(allianceBuildings.mapY, box.minY, box.maxY),
        ),
      );
    for (const building of nearbyBuildings) {
      if (within(building.mapX, building.mapY, config.FLAG_MIN_SPACING))
        throw new Error("TOO_CLOSE");
    }

    const nearbyNodes = await tx
      .select({ mapX: nodes.mapX, mapY: nodes.mapY, radius: nodes.radius })
      .from(nodes)
      .where(
        and(
          between(nodes.mapX, box.minX, box.maxX),
          between(nodes.mapY, box.minY, box.maxY),
          eq(nodes.status, "active"),
        ),
      );
    for (const node of nearbyNodes) {
      if (
        within(
          node.mapX,
          node.mapY,
          node.radius + config.FLAG_RADIUS + config.FLAG_OBJECT_CLEARANCE,
        )
      )
        throw new Error("TOO_CLOSE");
    }

    const nearbyNpcs = await tx
      .select({
        mapX: npcs.mapX,
        mapY: npcs.mapY,
        radius: npcs.standoffRadius,
      })
      .from(npcs)
      .where(
        and(
          between(npcs.mapX, box.minX, box.maxX),
          between(npcs.mapY, box.minY, box.maxY),
          ne(npcs.status, "defeated"),
        ),
      );
    for (const npc of nearbyNpcs) {
      if (
        within(
          npc.mapX,
          npc.mapY,
          npc.radius + config.FLAG_RADIUS + config.FLAG_OBJECT_CLEARANCE,
        )
      )
        throw new Error("TOO_CLOSE");
    }
  }

  private async assertOutsideTerritory(
    tx: Pick<DB, "select">,
    mapX: number,
    mapY: number,
  ): Promise<void> {
    const reach = ALLIANCE_BUILDING_CONFIG.FLAG_TERRITORY_RADIUS;
    const [inside] = await tx
      .select({ id: allianceBuildings.id })
      .from(allianceBuildings)
      .where(
        and(
          between(allianceBuildings.mapX, mapX - reach, mapX + reach),
          between(allianceBuildings.mapY, mapY - reach, mapY + reach),
        ),
      )
      .limit(1);
    if (inside) throw new Error("INSIDE_TERRITORY");
  }

  private async assertConnected(
    tx: Pick<DB, "select">,
    allianceId: string,
    mapX: number,
    mapY: number,
  ): Promise<void> {
    const built = await tx
      .select({ mapX: allianceBuildings.mapX, mapY: allianceBuildings.mapY })
      .from(allianceBuildings)
      .where(
        and(
          eq(allianceBuildings.allianceId, allianceId),
          eq(allianceBuildings.status, "built"),
        ),
      );
    if (built.length === 0) return;
    const reach = ALLIANCE_BUILDING_CONFIG.FLAG_TERRITORY_RADIUS * 2;
    const touches = built.some(
      (flag) =>
        Math.abs(flag.mapX - mapX) <= reach &&
        Math.abs(flag.mapY - mapY) <= reach,
    );
    if (!touches) throw new Error("NOT_CONNECTED");
  }

  async listForPlayer(playerId: string): Promise<AllianceBuildingWire[]> {
    const [membership] = await this.db
      .select({ allianceId: allianceMembers.allianceId })
      .from(allianceMembers)
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);
    if (!membership) return [];
    const rows = await this.db
      .select({
        building: allianceBuildings,
        tag: alliances.tag,
        name: alliances.name,
      })
      .from(allianceBuildings)
      .innerJoin(alliances, eq(alliances.id, allianceBuildings.allianceId))
      .where(eq(allianceBuildings.allianceId, membership.allianceId))
      .orderBy(allianceBuildings.startedAt);
    return rows.map((row) => toAllianceBuildingWire(row.building, row));
  }

  async getInBounds(bounds: ViewportBounds): Promise<AllianceBuildingWire[]> {
    const rows = await this.db
      .select({
        building: allianceBuildings,
        tag: alliances.tag,
        name: alliances.name,
      })
      .from(allianceBuildings)
      .innerJoin(alliances, eq(alliances.id, allianceBuildings.allianceId))
      .where(
        and(
          between(allianceBuildings.mapX, bounds.minX, bounds.maxX),
          between(allianceBuildings.mapY, bounds.minY, bounds.maxY),
        ),
      );
    return rows.map((row) => toAllianceBuildingWire(row.building, row));
  }

  async getDetail(buildingId: string): Promise<AllianceBuildingDetail | null> {
    const [row] = await this.db
      .select({
        building: allianceBuildings,
        tag: alliances.tag,
        name: alliances.name,
      })
      .from(allianceBuildings)
      .innerJoin(alliances, eq(alliances.id, allianceBuildings.allianceId))
      .where(eq(allianceBuildings.id, buildingId))
      .limit(1);
    if (!row) return null;

    const garrisonRows = await this.db
      .select({
        marchId: marches.id,
        kingdomId: marches.attackerKingdomId,
        kingdomName: kingdoms.name,
        playerName: players.username,
        troops: sql<number>`COALESCE(SUM(${marchTroops.count}), 0)::int`,
      })
      .from(marches)
      .innerJoin(kingdoms, eq(kingdoms.id, marches.attackerKingdomId))
      .innerJoin(players, eq(players.id, kingdoms.playerId))
      .leftJoin(marchTroops, eq(marchTroops.marchId, marches.id))
      .where(
        and(
          eq(marches.targetAllianceBuildingId, buildingId),
          eq(marches.status, "garrisoned"),
        ),
      )
      .groupBy(marches.id, kingdoms.name, players.username);

    return {
      building: toAllianceBuildingWire(row.building, row),
      garrison: garrisonRows,
    };
  }

  async evictPlayer(playerId: string): Promise<void> {
    const rows = await this.db
      .select({ marchId: marches.id })
      .from(marches)
      .innerJoin(kingdoms, eq(kingdoms.id, marches.attackerKingdomId))
      .where(
        and(
          eq(kingdoms.playerId, playerId),
          isNotNull(marches.targetAllianceBuildingId),
          inArray(marches.status, [...BUILD_MARCH_STATUSES]),
        ),
      );
    const marchService = new MarchService(this.db);
    for (const row of rows) {
      await marchService.recallBuildMarch(row.marchId);
    }
  }

  async evictAlliance(allianceId: string): Promise<string[]> {
    const buildings = await this.db
      .select({ id: allianceBuildings.id })
      .from(allianceBuildings)
      .where(eq(allianceBuildings.allianceId, allianceId));
    const buildingIds = buildings.map((row) => row.id);
    await this.recallBuildersOf(buildingIds);
    return buildingIds;
  }

  private async recallBuildersOf(buildingIds: string[]): Promise<void> {
    if (buildingIds.length === 0) return;
    const builders = await this.db
      .select({ id: marches.id })
      .from(marches)
      .where(
        and(
          inArray(marches.targetAllianceBuildingId, buildingIds),
          inArray(marches.status, [...BUILD_MARCH_STATUSES]),
        ),
      );
    const marchService = new MarchService(this.db);
    for (const builder of builders) {
      await marchService.recallBuildMarch(builder.id);
    }
  }

  async demolish(input: {
    playerId: string;
    buildingId: string;
  }): Promise<void> {
    const [membership] = await this.db
      .select({
        allianceId: allianceMembers.allianceId,
        rank: allianceMembers.rank,
      })
      .from(allianceMembers)
      .where(eq(allianceMembers.playerId, input.playerId))
      .limit(1);
    if (!membership) throw new Error("NOT_IN_ALLIANCE");
    if (!getRankDefinition(membership.rank).canBuild) {
      throw new Error("INSUFFICIENT_RANK");
    }

    const [building] = await this.db
      .select({
        id: allianceBuildings.id,
        allianceId: allianceBuildings.allianceId,
      })
      .from(allianceBuildings)
      .where(eq(allianceBuildings.id, input.buildingId))
      .limit(1);
    if (!building) throw new Error("NOT_FOUND");
    if (building.allianceId !== membership.allianceId) {
      throw new Error("NOT_YOUR_BUILDING");
    }

    await this.recallBuildersOf([building.id]);
    const [deleted] = await this.db
      .delete(allianceBuildings)
      .where(eq(allianceBuildings.id, building.id))
      .returning({ id: allianceBuildings.id });
    if (!deleted) throw new Error("NOT_FOUND");
    this.announceRemoved([building.id]);
  }

  placementRules() {
    const config = ALLIANCE_BUILDING_CONFIG;
    return {
      flag: {
        buildSeconds: config.FLAG_BUILD_SECONDS,
        ratePerTroop: config.FLAG_BUILD_RATE_PER_TROOP,
        territoryRadius: config.FLAG_TERRITORY_RADIUS,
        minSpacing: config.FLAG_MIN_SPACING,
        kingdomClearance: config.FLAG_KINGDOM_CLEARANCE,
      },
    };
  }

  announceRemoved(buildingIds: string[]): void {
    for (const buildingId of buildingIds) {
      cancelAllianceBuildingSchedule(buildingId);
      roomRegistry.broadcastAllianceBuildingRemoved(buildingId);
    }
  }

  async sync(buildingId: string): Promise<AllianceBuildingWire | null> {
    return syncAllianceBuilding(this.db, buildingId);
  }
}
