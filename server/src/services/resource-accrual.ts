import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { kingdoms } from "../db/schema.js";

type KingdomRow = typeof kingdoms.$inferSelect;

const utcNow = sql`(now() at time zone 'utc')`;

const staleEnough = sql`${kingdoms.resourcesLastCalculatedAt} <= ${utcNow} - interval '60 seconds'`;

function accrualSetClause() {
  const elapsedHours = sql`extract(epoch from (${utcNow} - ${kingdoms.resourcesLastCalculatedAt})) / 3600.0`;
  return {
    food: sql`${kingdoms.food} + floor(${kingdoms.foodPerHour} * ${elapsedHours})::bigint`,
    wood: sql`${kingdoms.wood} + floor(${kingdoms.woodPerHour} * ${elapsedHours})::bigint`,
    stone: sql`${kingdoms.stone} + floor(${kingdoms.stonePerHour} * ${elapsedHours})::bigint`,
    iron: sql`${kingdoms.iron} + floor(${kingdoms.ironPerHour} * ${elapsedHours})::bigint`,
    gold: sql`${kingdoms.gold} + floor(${kingdoms.goldPerHour} * ${elapsedHours})::bigint`,
    resourcesLastCalculatedAt: utcNow,
    updatedAt: utcNow,
  };
}

export async function accrueKingdomResources(
  db: DB,
  kingdomId: string,
): Promise<KingdomRow | null> {
  const [updated] = await db
    .update(kingdoms)
    .set(accrualSetClause())
    .where(and(eq(kingdoms.id, kingdomId), staleEnough))
    .returning();
  if (updated) return updated;

  return (
    (await db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdomId),
    })) ?? null
  );
}

export async function accrueManyKingdomResources(
  db: DB,
  kingdomIds: readonly string[],
): Promise<KingdomRow[]> {
  if (kingdomIds.length === 0) return [];

  return db
    .update(kingdoms)
    .set(accrualSetClause())
    .where(and(inArray(kingdoms.id, kingdomIds as string[]), staleEnough))
    .returning();
}
