import { eq } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { kingdomTroops, kingdoms, troops } from "../db/schema.js";
import { recomputeKingdomPower } from "./kingdom-power.js";

export async function topUpKingdomTroops(
  database: DB,
  kingdomId: string,
): Promise<{ troopsToppedUp: number; totalPower: number } | null> {
  const kingdom = await database.query.kingdoms.findFirst({
    where: eq(kingdoms.id, kingdomId),
    columns: { faction: true },
  });
  if (!kingdom) return null;

  const catalog = await database
    .select({ troopId: troops.id })
    .from(troops)
    .where(eq(troops.faction, kingdom.faction));

  for (const { troopId } of catalog) {
    await database
      .insert(kingdomTroops)
      .values({ kingdomId, troopId, count: 1000, woundedCount: 0 })
      .onConflictDoUpdate({
        target: [kingdomTroops.kingdomId, kingdomTroops.troopId],
        set: { count: 1000, updatedAt: new Date() },
      });
  }

  const totalPower = await recomputeKingdomPower(database, kingdomId);
  return { troopsToppedUp: catalog.length, totalPower };
}
