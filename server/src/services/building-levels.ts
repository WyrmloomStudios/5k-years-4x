import { eq, max } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { buildings } from "../db/schema.js";

export async function kingdomBuildingLevels(
  executor: Pick<DB, "select">,
  kingdomId: string,
): Promise<Map<string, number>> {
  const rows = await executor
    .select({ type: buildings.type, level: max(buildings.level) })
    .from(buildings)
    .where(eq(buildings.kingdomId, kingdomId))
    .groupBy(buildings.type);
  return new Map(rows.map((row) => [row.type, Number(row.level ?? 0)]));
}
