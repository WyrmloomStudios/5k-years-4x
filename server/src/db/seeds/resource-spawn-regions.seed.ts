import { eq } from "drizzle-orm";
import type { DB } from "../index.js";
import { nodeSpawnRegions } from "../schema.js";

interface StaticResourceRegion {
  name: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  targetDensity: number;
  tierMin: number;
  tierMax: number;
}

export const STATIC_RESOURCE_SPAWN_REGIONS: readonly StaticResourceRegion[] = [
  {
    name: "World",
    minX: 0,
    minY: 0,
    maxX: 1000,
    maxY: 1000,
    targetDensity: 3000,
    tierMin: 1,
    tierMax: 6,
  },
];

export async function seedResourceSpawnRegions(db: DB) {
  const existing = await db
    .select({ id: nodeSpawnRegions.id })
    .from(nodeSpawnRegions)
    .where(eq(nodeSpawnRegions.category, "resource"))
    .limit(1);
  if (existing.length > 0) return;

  await db.insert(nodeSpawnRegions).values(
    STATIC_RESOURCE_SPAWN_REGIONS.map((r) => ({
      ...r,
      category: "resource" as const,
    })),
  );
}
