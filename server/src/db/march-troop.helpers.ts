import { eq } from "drizzle-orm";
import type { DB } from "./index.js";
import { marchTroops } from "./schema.js";
import { requireTroopEntries } from "./troop-catalog.js";

export interface MarchTroopRow {
  marchTroopId: string;
  troopId: string;
  type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
  name: string;
  faction: "orc" | "human" | "dwarf";
  tier: number;
  count: number;
  woundedCount: number;
  speed: number;
  power: number;
  attack: number;
  defense: number;
  health: number;
  load: number;
  attackRange: number;
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  critChance: number;
  critDamage: number;
}

type DbExecutor = Pick<DB, "select">;

export async function loadMarchTroops(
  db: DbExecutor,
  marchId: string,
): Promise<MarchTroopRow[]> {
  const rows = await db
    .select({
      marchTroopId: marchTroops.id,
      troopId: marchTroops.troopId,
      count: marchTroops.count,
      woundedCount: marchTroops.woundedCount,
    })
    .from(marchTroops)
    .where(eq(marchTroops.marchId, marchId));

  const catalog = await requireTroopEntries(
    db,
    rows.map((row) => row.troopId),
  );

  return rows.map((row) => {
    const entry = catalog.get(row.troopId)!;
    return {
      marchTroopId: row.marchTroopId,
      troopId: row.troopId,
      type: entry.type,
      name: entry.name,
      faction: entry.faction,
      tier: entry.tier,
      count: row.count,
      woundedCount: row.woundedCount,
      speed: entry.speed,
      power: entry.power,
      attack: entry.attack,
      defense: entry.defense,
      health: entry.health,
      load: entry.load,
      attackRange: entry.attackRange,
      hitChance: entry.hitChance,
      evasionChance: entry.evasionChance,
      blockChance: entry.blockChance,
      critChance: entry.critChance,
      critDamage: entry.critDamage,
    };
  });
}

export interface MarchTroopCountsByType {
  infantry: number;
  cavalry: number;
  archers: number;
  spearmen: number;
  siege: number;
}

export function bucketMarchTroopsByType(
  rows: { type: MarchTroopRow["type"]; count: number }[],
): MarchTroopCountsByType {
  const buckets: MarchTroopCountsByType = {
    infantry: 0,
    cavalry: 0,
    archers: 0,
    spearmen: 0,
    siege: 0,
  };
  for (const row of rows) {
    if (row.type === "archer") buckets.archers += row.count;
    else buckets[row.type] += row.count;
  }
  return buckets;
}

export function slowestSpeed(rows: MarchTroopRow[]): number {
  let slowest = Infinity;
  for (const row of rows) {
    if (row.count <= 0) continue;
    if (row.speed < slowest) slowest = row.speed;
  }
  return slowest;
}
