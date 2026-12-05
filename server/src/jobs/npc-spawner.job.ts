import { randomInt } from "node:crypto";
import {
  and,
  between,
  eq,
  gte,
  lt,
  lte,
  ne,
  notExists,
  sql,
} from "drizzle-orm";
import { db } from "../db/index.js";
import { KINGDOM_CLEAR_RADIUS } from "../config/kingdom.config.js";
import {
  isClearOfCastles,
  lockMapPlacement,
} from "../services/kingdom-placement.js";
import {
  kingdoms,
  marches,
  npcDefinitions,
  npcDefinitionTroops,
  npcs,
  npcSpawnRegions,
  allianceBuildings,
} from "../db/schema.js";
import { requireTroopEntries } from "../db/troop-catalog.js";
import {
  NPC_DEFEATED_RETENTION_HOURS,
  NPC_KINGDOM_SAFE_RADIUS,
  NPC_MIN_SPACING,
  TIER_TYPE_POOL,
  type NpcTier,
  type NpcType,
} from "../config/npc.config.js";
import { roomRegistry } from "../registry/room.registry.js";

const COORD_PICK_ATTEMPTS = 20;
const DELIBERATE_SPAWN_MAX_RADIUS = 12;
const DELIBERATE_SPAWN_KINGDOM_SAFE_RADIUS = KINGDOM_CLEAR_RADIUS;
const DELIBERATE_SPAWN_MIN_SPACING = 1;
const LOOT_SEED_MAX = 2 ** 31;

type SpawnRegion = typeof npcSpawnRegions.$inferSelect;

let running = false;

export async function runNpcSpawnerJob() {
  if (running) return;
  running = true;
  try {
    await reapDefeatedNpcs();
    const regions = await db.select().from(npcSpawnRegions);
    if (regions.length === 0) return;

    let spawned = 0;
    for (const region of regions) {
      spawned += await topUpRegion(region);
    }

    if (spawned > 0) {
      console.log(
        `[NpcSpawner] Spawned ${spawned} NPCs across ${regions.length} regions`,
      );
    }
  } finally {
    running = false;
  }
}

async function reapDefeatedNpcs(): Promise<void> {
  const cutoff = new Date(
    Date.now() - NPC_DEFEATED_RETENTION_HOURS * 60 * 60 * 1000,
  );
  const reaped = await db
    .delete(npcs)
    .where(
      and(
        eq(npcs.status, "defeated"),
        lt(npcs.defeatedAt, cutoff),
        notExists(
          db
            .select({ id: marches.id })
            .from(marches)
            .where(eq(marches.targetNpcId, npcs.id)),
        ),
      ),
    )
    .returning({ id: npcs.id });

  for (const npc of reaped) roomRegistry.broadcastNpcRemoved(npc.id);
  if (reaped.length > 0) {
    console.log(`[NpcSpawner] Reaped ${reaped.length} defeated NPCs`);
  }
}

async function topUpRegion(region: SpawnRegion): Promise<number> {
  const idleCount = await countIdleNpcsInRegion(region.id);
  const deficit = region.targetDensity - idleCount;
  if (deficit <= 0) return 0;

  let created = 0;
  for (let i = 0; i < deficit; i++) {
    const ok = await spawnOneNpc(region);
    if (ok) created++;
  }

  await db
    .update(npcSpawnRegions)
    .set({ lastSpawnTickAt: new Date() })
    .where(eq(npcSpawnRegions.id, region.id));

  return created;
}

async function countIdleNpcsInRegion(regionId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(npcs)
    .where(and(eq(npcs.spawnRegionId, regionId), eq(npcs.status, "idle")));
  return row?.count ?? 0;
}

async function spawnOneNpc(region: SpawnRegion): Promise<boolean> {
  const tier = rollTier(region);
  const type = rollType(tier);

  const candidates = await db
    .select()
    .from(npcDefinitions)
    .where(
      and(
        eq(npcDefinitions.type, type),
        lte(npcDefinitions.tierMin, tier),
        gte(npcDefinitions.tierMax, tier),
      ),
    );

  if (candidates.length === 0) return false;

  const totalWeight = candidates.reduce((sum, npc) => sum + npc.spawnWeight, 0);
  let randomRoll = Math.random() * totalWeight;

  let definition = candidates[0];
  for (const npc of candidates) {
    if (randomRoll < npc.spawnWeight) {
      definition = npc;
      break;
    }
    randomRoll -= npc.spawnWeight;
  }

  const coord = await pickFreeCoord(region);
  if (!coord) return false;

  const composition = await loadComposition(definition!.id);

  const [inserted] = await db.transaction(async (tx) => {
    await lockMapPlacement(tx);
    if (!(await isClearOfCastles(tx, coord, NPC_KINGDOM_SAFE_RADIUS)))
      return [];
    return tx
      .insert(npcs)
      .values({
        npcDefinitionId: definition!.id,
        type,
        tier,
        spawnRegionId: region.id,
        mapX: coord.x,
        mapY: coord.y,
        homeX: coord.x,
        homeY: coord.y,
        standoffRadius: definition!.standoffRadius,
        lootSeed: Math.floor(Math.random() * LOOT_SEED_MAX),
      })
      .returning({
        id: npcs.id,
        status: npcs.status,
      });
  });

  if (inserted) {
    roomRegistry.broadcastNpcSpawned({
      id: inserted.id,
      type,
      classification: definition!.classification,
      portraitKey: definition!.portraitKey,
      prefabKey: definition!.prefabKey,
      level: definition!.level,
      name: definition!.name,
      description: definition!.description ?? "",
      tier,
      status: inserted.status,
      mapX: coord.x,
      mapY: coord.y,
      standoffRadius: definition!.standoffRadius,
      troops: composition,
    });
  }

  return Boolean(inserted);
}

interface NpcTroopWire {
  troopId: string;
  type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
  name: string;
  count: number;
  power: number;
}

async function loadComposition(
  npcDefinitionId: string,
): Promise<NpcTroopWire[]> {
  const rows = await db
    .select({
      troopId: npcDefinitionTroops.troopId,
      count: npcDefinitionTroops.count,
    })
    .from(npcDefinitionTroops)
    .where(eq(npcDefinitionTroops.npcDefinitionId, npcDefinitionId));

  const catalog = await requireTroopEntries(
    db,
    rows.map((row) => row.troopId),
  );

  return rows.map((row) => {
    const entry = catalog.get(row.troopId)!;
    return {
      troopId: row.troopId,
      type: entry.type,
      name: entry.name,
      count: row.count,
      power: entry.power,
    };
  });
}

function rollTier(region: SpawnRegion): NpcTier {
  return randomInt(region.tierMin, region.tierMax + 1) as NpcTier;
}

function rollType(tier: NpcTier): NpcType {
  const pool = TIER_TYPE_POOL[tier];
  return pool[randomInt(0, pool.length)]!;
}

export async function spawnNpcFromDefinition(input: {
  definitionKey: string;
  nearX: number;
  nearY: number;
  maxRadius?: number;
}): Promise<{ id: string; mapX: number; mapY: number; name: string } | null> {
  const maxRadius = input.maxRadius ?? DELIBERATE_SPAWN_MAX_RADIUS;
  const label =
    `key="${input.definitionKey}" near=(${input.nearX},${input.nearY}) ` +
    `maxRadius=${maxRadius}`;

  const definition = await db.query.npcDefinitions.findFirst({
    where: eq(npcDefinitions.key, input.definitionKey),
  });
  if (!definition) {
    console.warn(
      `[NpcSpawner] Deliberate spawn failed (${label}): no npc_definitions ` +
        `row with that key. Has the definition seed run?`,
    );
    return null;
  }

  const [region] = await db
    .select({ id: npcSpawnRegions.id })
    .from(npcSpawnRegions)
    .limit(1);
  if (!region) {
    console.warn(
      `[NpcSpawner] Deliberate spawn failed (${label}): npc_spawn_regions is ` +
        `empty, and npcs.spawn_region_id is NOT NULL.`,
    );
    return null;
  }

  const coord = await findFreeCoordNear(input.nearX, input.nearY, maxRadius);
  if (!coord) {
    console.warn(
      `[NpcSpawner] Deliberate spawn failed (${label}): every tile in range ` +
        `is blocked — kingdom within ` +
        `${DELIBERATE_SPAWN_KINGDOM_SAFE_RADIUS}, or live NPC within ` +
        `${DELIBERATE_SPAWN_MIN_SPACING}.`,
    );
    return null;
  }

  const composition = await loadComposition(definition.id);

  const [inserted] = await db.transaction(async (tx) => {
    await lockMapPlacement(tx);
    if (
      !(await isClearOfCastles(tx, coord, DELIBERATE_SPAWN_KINGDOM_SAFE_RADIUS))
    )
      return [];
    return tx
      .insert(npcs)
      .values({
        npcDefinitionId: definition.id,
        type: definition.type,
        tier: definition.tierMin,
        spawnRegionId: region.id,
        mapX: coord.x,
        mapY: coord.y,
        homeX: coord.x,
        homeY: coord.y,
        standoffRadius: definition.standoffRadius,
        lootSeed: Math.floor(Math.random() * LOOT_SEED_MAX),
      })
      .returning({ id: npcs.id, status: npcs.status });
  });

  if (!inserted) {
    console.warn(
      `[NpcSpawner] Deliberate spawn failed (${label}): insert into npcs ` +
        `returned no row.`,
    );
    return null;
  }

  console.log(
    `[NpcSpawner] Deliberate spawn ok (${label}): "${definition.name}" ` +
      `id=${inserted.id} at (${coord.x},${coord.y})`,
  );

  roomRegistry.broadcastNpcSpawned({
    id: inserted.id,
    type: definition.type,
    classification: definition.classification,
    portraitKey: definition.portraitKey,
    prefabKey: definition.prefabKey,
    level: definition.level,
    name: definition.name,
    description: definition.description ?? "",
    tier: definition.tierMin,
    status: inserted.status,
    mapX: coord.x,
    mapY: coord.y,
    standoffRadius: definition.standoffRadius,
    troops: composition,
  });

  return {
    id: inserted.id,
    mapX: coord.x,
    mapY: coord.y,
    name: definition.name,
  };
}

async function findFreeCoordNear(
  originX: number,
  originY: number,
  maxRadius: number,
): Promise<{ x: number; y: number } | null> {
  for (let radius = 1; radius <= maxRadius; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        const x = originX + dx;
        const y = originY + dy;
        if (await isTileFree(x, y, DELIBERATE_TILE_BUFFERS)) return { x, y };
      }
    }
  }
  return null;
}

async function pickFreeCoord(
  region: SpawnRegion,
): Promise<{ x: number; y: number } | null> {
  for (let i = 0; i < COORD_PICK_ATTEMPTS; i++) {
    const x = randomInt(region.minX, region.maxX);
    const y = randomInt(region.minY, region.maxY);
    if (await isTileFree(x, y)) return { x, y };
  }
  return null;
}

export interface TileBuffers {
  kingdomSafeRadius: number;
  npcSpacing: number;
}

const AMBIENT_TILE_BUFFERS: TileBuffers = {
  kingdomSafeRadius: NPC_KINGDOM_SAFE_RADIUS,
  npcSpacing: NPC_MIN_SPACING,
};

const DELIBERATE_TILE_BUFFERS: TileBuffers = {
  kingdomSafeRadius: DELIBERATE_SPAWN_KINGDOM_SAFE_RADIUS,
  npcSpacing: DELIBERATE_SPAWN_MIN_SPACING,
};

export async function isTileFree(
  x: number,
  y: number,
  buffers: TileBuffers = AMBIENT_TILE_BUFFERS,
): Promise<boolean> {
  const [flag] = await db
    .select({ id: allianceBuildings.id })
    .from(allianceBuildings)
    .where(
      and(
        between(
          allianceBuildings.mapX,
          x - buffers.kingdomSafeRadius,
          x + buffers.kingdomSafeRadius,
        ),
        between(
          allianceBuildings.mapY,
          y - buffers.kingdomSafeRadius,
          y + buffers.kingdomSafeRadius,
        ),
      ),
    )
    .limit(1);
  if (flag) return false;

  const [kingdom] = await db
    .select({ id: kingdoms.id })
    .from(kingdoms)
    .where(
      and(
        between(
          kingdoms.mapX,
          x - buffers.kingdomSafeRadius,
          x + buffers.kingdomSafeRadius,
        ),
        between(
          kingdoms.mapY,
          y - buffers.kingdomSafeRadius,
          y + buffers.kingdomSafeRadius,
        ),
      ),
    )
    .limit(1);
  if (kingdom) return false;

  const [nearby] = await db
    .select({ id: npcs.id })
    .from(npcs)
    .where(
      and(
        between(npcs.mapX, x - buffers.npcSpacing, x + buffers.npcSpacing),
        between(npcs.mapY, y - buffers.npcSpacing, y + buffers.npcSpacing),
        ne(npcs.status, "defeated"),
      ),
    )
    .limit(1);
  return !nearby;
}
