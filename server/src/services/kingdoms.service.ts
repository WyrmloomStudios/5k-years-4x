import { and, eq, gte, lte, or } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  allianceMembers,
  alliances,
  buildings,
  kingdoms,
  kingdomStats,
  players,
} from "../db/schema.js";

export interface KingdomViewportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface GetKingdomsOptions {
  bounds?: KingdomViewportBounds;
  alwaysIncludePlayerId?: string;
}

export class KingdomsService {
  constructor(private readonly db: DB) {}

  async getKingdoms(options: GetKingdomsOptions = {}) {
    const { bounds, alwaysIncludePlayerId } = options;

    const inBounds = bounds
      ? and(
          gte(kingdoms.mapX, bounds.minX),
          lte(kingdoms.mapX, bounds.maxX),
          gte(kingdoms.mapY, bounds.minY),
          lte(kingdoms.mapY, bounds.maxY),
        )
      : undefined;

    const where =
      inBounds && alwaysIncludePlayerId
        ? or(inBounds, eq(kingdoms.playerId, alwaysIncludePlayerId))
        : inBounds;

    const rows = await this.db
      .select({
        id: kingdoms.id,
        playerId: kingdoms.playerId,
        playerUsername: players.username,
        allianceTag: alliances.tag,
        name: kingdoms.name,
        faction: kingdoms.faction,
        mapX: kingdoms.mapX,
        mapY: kingdoms.mapY,
        totalPower: kingdoms.totalPower,
        kills: kingdomStats.kills,
        deaths: kingdomStats.deaths,
        castleLevel: buildings.level,
      })
      .from(kingdoms)
      .leftJoin(players, eq(players.id, kingdoms.playerId))
      .leftJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
      .leftJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
      .leftJoin(kingdomStats, eq(kingdomStats.kingdomId, kingdoms.id))
      .leftJoin(
        buildings,
        and(eq(buildings.kingdomId, kingdoms.id), eq(buildings.type, "castle")),
      )
      .where(where);

    return rows.map((row) => ({
      ...row,
      playerUsername: row.playerUsername ?? "",
      allianceTag: row.allianceTag ?? "",
      kills: row.kills ?? 0,
      deaths: row.deaths ?? 0,
      castleLevel: row.castleLevel ?? 1,
    }));
  }
}
