import type { DB } from "../index.js";
import { npcSpawnRegions } from "../schema.js";

interface StaticSpawnRegion {
  name: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  targetDensity: number;
  tierMin: number;
  tierMax: number;
}

export const STATIC_NPC_SPAWN_REGIONS: readonly StaticSpawnRegion[] = [
  {
    name: "World",
    minX: 0,
    minY: 0,
    maxX: 1000,
    maxY: 1000,
    targetDensity: 2000,
    tierMin: 1,
    tierMax: 6,
  },
];

export async function seedNpcSpawnRegions(db: DB) {
  const existing = await db
    .select({ id: npcSpawnRegions.id })
    .from(npcSpawnRegions)
    .limit(1);
  if (existing.length > 0) return;

  await db.insert(npcSpawnRegions).values([...STATIC_NPC_SPAWN_REGIONS]);
}
