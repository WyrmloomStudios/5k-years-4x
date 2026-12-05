import { and, asc, eq } from "drizzle-orm";
import type { DB } from "./index.js";
import { factionEnum, kingdomTroops, troops } from "./schema.js";

type DbExecutor = Pick<DB, "select">;

export type TroopTypeKey =
  "infantry" | "cavalry" | "archer" | "spearmen" | "siege";

export type Faction = (typeof factionEnum.enumValues)[number];

export async function findKingdomTroopRowByType(
  db: DbExecutor,
  kingdomId: string,
  faction: Faction,
  type: TroopTypeKey,
) {
  const [row] = await db
    .select({
      kingdomTroopId: kingdomTroops.id,
      count: kingdomTroops.count,
      troopId: kingdomTroops.troopId,
    })
    .from(kingdomTroops)
    .innerJoin(troops, eq(kingdomTroops.troopId, troops.id))
    .where(
      and(
        eq(kingdomTroops.kingdomId, kingdomId),
        eq(troops.faction, faction),
        eq(troops.type, type),
      ),
    )
    .orderBy(asc(troops.tier))
    .limit(1);
  return row ?? null;
}

export async function getCatalogTroopIdByType(
  db: DbExecutor,
  faction: Faction,
  type: TroopTypeKey,
) {
  const [row] = await db
    .select({ id: troops.id })
    .from(troops)
    .where(and(eq(troops.faction, faction), eq(troops.type, type)))
    .orderBy(asc(troops.tier))
    .limit(1);
  return row?.id ?? null;
}
