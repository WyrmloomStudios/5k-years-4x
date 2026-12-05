import { eq, inArray } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { allianceMembers, kingdoms } from "../db/schema.js";

export async function kingdomIdOfPlayer(
  db: DB,
  playerId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: kingdoms.id })
    .from(kingdoms)
    .where(eq(kingdoms.playerId, playerId))
    .limit(1);
  return row?.id ?? null;
}

export async function allianceIdOfKingdom(
  db: DB,
  kingdomId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ allianceId: allianceMembers.allianceId })
    .from(kingdoms)
    .innerJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
    .where(eq(kingdoms.id, kingdomId))
    .limit(1);
  return row?.allianceId ?? null;
}

export async function allianceIdsOfKingdoms(
  db: DB,
  kingdomIds: readonly string[],
): Promise<Map<string, string>> {
  if (kingdomIds.length === 0) return new Map();
  const rows = await db
    .select({
      kingdomId: kingdoms.id,
      allianceId: allianceMembers.allianceId,
    })
    .from(kingdoms)
    .innerJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
    .where(inArray(kingdoms.id, [...new Set(kingdomIds)]));
  return new Map(rows.map((row) => [row.kingdomId, row.allianceId]));
}

export async function areAllied(
  db: DB,
  firstKingdomId: string,
  secondKingdomId: string,
): Promise<boolean> {
  if (firstKingdomId === secondKingdomId) return false;

  const rows = await db
    .select({
      kingdomId: kingdoms.id,
      allianceId: allianceMembers.allianceId,
    })
    .from(kingdoms)
    .innerJoin(allianceMembers, eq(allianceMembers.playerId, kingdoms.playerId))
    .where(inArray(kingdoms.id, [firstKingdomId, secondKingdomId]));

  return rows.length === 2 && rows[0]!.allianceId === rows[1]!.allianceId;
}
