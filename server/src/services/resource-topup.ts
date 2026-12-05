import { eq, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { kingdoms } from "../db/schema.js";
import { DEV_STARTING_RESOURCES } from "../config/kingdom.config.js";

export async function topUpKingdomResources(
  database: DB,
  kingdomId: string,
  floor: Record<keyof typeof DEV_STARTING_RESOURCES, number> = DEV_STARTING_RESOURCES,
): Promise<typeof kingdoms.$inferSelect | null> {
  const [updated] = await database
    .update(kingdoms)
    .set({
      food: sql`GREATEST(${kingdoms.food}, ${floor.food})`,
      wood: sql`GREATEST(${kingdoms.wood}, ${floor.wood})`,
      stone: sql`GREATEST(${kingdoms.stone}, ${floor.stone})`,
      iron: sql`GREATEST(${kingdoms.iron}, ${floor.iron})`,
      gold: sql`GREATEST(${kingdoms.gold}, ${floor.gold})`,
      updatedAt: new Date(),
    })
    .where(eq(kingdoms.id, kingdomId))
    .returning();
  return updated ?? null;
}
