import type { DB } from "../db/index.js";
import { kingdoms, kingdomTroops, marches, marchTroops } from "../db/schema.js";
import { and, eq, ne } from "drizzle-orm";
import { requireTroopEntries } from "../db/troop-catalog.js";
import { roomRegistry } from "../registry/room.registry.js";

interface TroopCountRow {
  kingdomId: string;
  troopId: string;
  count: number;
}

export interface KingdomPowerDrift {
  kingdomId: string;
  stored: number;
  computed: number;
}

export interface ReconcileReport {
  checked: number;
  corrected: KingdomPowerDrift[];
}

async function loadGarrisonRows(
  db: DB,
  kingdomId?: string,
): Promise<TroopCountRow[]> {
  const query = db
    .select({
      kingdomId: kingdomTroops.kingdomId,
      troopId: kingdomTroops.troopId,
      count: kingdomTroops.count,
    })
    .from(kingdomTroops);

  return kingdomId
    ? await query.where(eq(kingdomTroops.kingdomId, kingdomId))
    : await query;
}

async function loadDeployedRows(
  db: DB,
  kingdomId?: string,
): Promise<TroopCountRow[]> {
  const query = db
    .select({
      kingdomId: marches.attackerKingdomId,
      troopId: marchTroops.troopId,
      count: marchTroops.count,
    })
    .from(marchTroops)
    .innerJoin(marches, eq(marchTroops.marchId, marches.id));

  return kingdomId
    ? await query.where(
        and(
          eq(marches.attackerKingdomId, kingdomId),
          ne(marches.status, "arrived"),
        ),
      )
    : await query.where(ne(marches.status, "arrived"));
}

async function sumPowerByKingdom(
  db: DB,
  rows: TroopCountRow[],
): Promise<Map<string, number>> {
  const catalog = await requireTroopEntries(
    db,
    rows.map((row) => row.troopId),
  );

  const totals = new Map<string, number>();
  for (const row of rows) {
    const power = row.count * catalog.get(row.troopId)!.power;
    totals.set(row.kingdomId, (totals.get(row.kingdomId) ?? 0) + power);
  }
  return totals;
}

export async function computeKingdomPower(
  db: DB,
  kingdomId: string,
): Promise<number> {
  const rows = [
    ...(await loadGarrisonRows(db, kingdomId)),
    ...(await loadDeployedRows(db, kingdomId)),
  ];
  const totals = await sumPowerByKingdom(db, rows);

  return totals.get(kingdomId) ?? 0;
}

export async function recomputeKingdomPower(
  db: DB,
  kingdomId: string,
): Promise<number> {
  const totalPower = await computeKingdomPower(db, kingdomId);

  const [current] = await db
    .select({ totalPower: kingdoms.totalPower, playerId: kingdoms.playerId })
    .from(kingdoms)
    .where(eq(kingdoms.id, kingdomId));

  if (!current || current.totalPower === totalPower) return totalPower;

  await persistPower(db, kingdomId, current.playerId, totalPower);

  return totalPower;
}

async function persistPower(
  db: DB,
  kingdomId: string,
  playerId: string,
  totalPower: number,
): Promise<void> {
  await db
    .update(kingdoms)
    .set({ totalPower, updatedAt: new Date() })
    .where(eq(kingdoms.id, kingdomId));

  roomRegistry.sendKingdomPower(playerId, kingdomId, totalPower);
}

export async function reconcileKingdomPowers(db: DB): Promise<ReconcileReport> {
  const rows = [
    ...(await loadGarrisonRows(db)),
    ...(await loadDeployedRows(db)),
  ];
  const computed = await sumPowerByKingdom(db, rows);

  const stored = await db
    .select({
      id: kingdoms.id,
      playerId: kingdoms.playerId,
      totalPower: kingdoms.totalPower,
    })
    .from(kingdoms);

  const corrected: KingdomPowerDrift[] = [];
  for (const kingdom of stored) {
    const expected = computed.get(kingdom.id) ?? 0;
    if (kingdom.totalPower === expected) continue;

    await persistPower(db, kingdom.id, kingdom.playerId, expected);
    corrected.push({
      kingdomId: kingdom.id,
      stored: kingdom.totalPower,
      computed: expected,
    });
  }

  return { checked: stored.length, corrected };
}
