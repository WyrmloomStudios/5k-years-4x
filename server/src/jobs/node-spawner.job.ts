import { randomInt } from "node:crypto";
import { and, between, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  kingdoms,
  nodeDefinitions,
  nodeSpawnRegions,
  nodes,
  allianceBuildings,
} from "../db/schema.js";
import { getNodeKind } from "../nodes/node-kinds.js";
import type { NodeCategory, NodeKind } from "../nodes/node-kind.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  lockMapPlacement,
  type MapExecutor,
} from "../services/kingdom-placement.js";

const COORD_PICK_ATTEMPTS = 20;

const INSERT_CHUNK_SIZE = 500;

const LIFESPAN_JITTER = 0.2;

type SpawnRegion = typeof nodeSpawnRegions.$inferSelect;
type NodeDefinition = typeof nodeDefinitions.$inferSelect;

interface SpawnCandidate {
  x: number;
  y: number;
  tier: number;
  subtype: string;
  definition: NodeDefinition;
  radius: number;
  data: Record<string, unknown>;
  expiresAt: Date | null;
}

let running = false;

export async function runNodeSpawnerJob() {
  if (running) return;
  running = true;
  try {
    await runTick();
  } finally {
    running = false;
  }
}

async function runTick() {
  const removed = await sweepSpentNodes();

  const regions = await db.select().from(nodeSpawnRegions);
  if (regions.length === 0) {
    if (removed > 0) console.log(`[Nodes] Removed ${removed} spent nodes`);
    return;
  }

  const definitionsByCategory = await loadEnabledDefinitions();

  let spawned = 0;
  for (const region of regions) {
    const kind = getNodeKind(region.category);
    if (!kind) continue;
    const defs = definitionsByCategory.get(region.category) ?? [];
    spawned += await topUpRegion(region, kind, defs);
  }

  if (spawned > 0 || removed > 0) {
    console.log(
      `[Nodes] +${spawned} spawned, -${removed} removed across ` +
        `${regions.length} region(s)`,
    );
  }
}

async function sweepSpentNodes(): Promise<number> {
  const now = new Date();
  const spent = await db
    .delete(nodes)
    .where(
      and(
        or(eq(nodes.status, "depleted"), lte(nodes.expiresAt, now)),
        isNull(nodes.occupiedByMarchId),
      ),
    )
    .returning({ id: nodes.id, category: nodes.category });

  if (spent.length > 0) {
    roomRegistry.broadcastNodesRemoved(
      spent.map((node) => ({ nodeId: node.id, category: node.category })),
    );
  }
  return spent.length;
}

async function loadEnabledDefinitions(): Promise<
  Map<NodeCategory, NodeDefinition[]>
> {
  const rows = await db
    .select()
    .from(nodeDefinitions)
    .where(eq(nodeDefinitions.enabled, true));

  const byCategory = new Map<NodeCategory, NodeDefinition[]>();
  for (const row of rows) {
    const list = byCategory.get(row.category);
    if (list) list.push(row);
    else byCategory.set(row.category, [row]);
  }
  return byCategory;
}

async function topUpRegion(
  region: SpawnRegion,
  kind: NodeKind,
  definitions: NodeDefinition[],
): Promise<number> {
  const activeCount = await countActiveNodesInRegion(region.id);
  const deficit = region.targetDensity - activeCount;
  if (deficit <= 0) return 0;

  const [nodeGrid, kingdomGrid] = await Promise.all([
    loadNodeGrid(region, kind),
    loadKingdomGrid(region, kind),
  ]);

  const candidates: SpawnCandidate[] = [];
  for (let i = 0; i < deficit; i++) {
    const candidate = rollCandidate(
      region,
      kind,
      definitions,
      nodeGrid,
      kingdomGrid,
    );
    if (!candidate) continue;
    nodeGrid.add(candidate.x, candidate.y);
    candidates.push(candidate);
  }
  if (candidates.length === 0) return 0;

  const created = await insertCandidates(region, kind, candidates);

  if (created > 0) {
    await db
      .update(nodeSpawnRegions)
      .set({ lastSpawnTickAt: new Date() })
      .where(eq(nodeSpawnRegions.id, region.id));
  }
  return created;
}

function rollCandidate(
  region: SpawnRegion,
  kind: NodeKind,
  definitions: NodeDefinition[],
  nodeGrid: OccupancyGrid,
  kingdomGrid: OccupancyGrid,
): SpawnCandidate | null {
  const tier = randomInt(region.tierMin, region.tierMax + 1);
  const subtype = kind.rollSubtype(tier);

  const pool = definitions.filter(
    (definition) =>
      definition.subtype === subtype &&
      definition.tierMin <= tier &&
      definition.tierMax >= tier,
  );
  if (pool.length === 0) return null;

  const definition = pickWeighted(pool);
  if (!definition) return null;

  const coord = pickFreeCoord(region, nodeGrid, kingdomGrid);
  if (!coord) return null;

  const spawn = kind.buildSpawn(definition, tier);
  return {
    x: coord.x,
    y: coord.y,
    tier,
    subtype,
    definition,
    radius: spawn.radius,
    data: spawn.data,
    expiresAt: rollExpiresAt(kind),
  };
}

function rollExpiresAt(kind: NodeKind): Date | null {
  if (kind.lifespanMs == null) return null;
  const jitter = 1 + (Math.random() * 2 - 1) * LIFESPAN_JITTER;
  return new Date(Date.now() + Math.round(kind.lifespanMs * jitter));
}

async function insertCandidates(
  region: SpawnRegion,
  kind: NodeKind,
  candidates: SpawnCandidate[],
): Promise<number> {
  let created = 0;
  for (let start = 0; start < candidates.length; start += INSERT_CHUNK_SIZE) {
    const batch = await db.transaction(async (tx) => {
      await lockMapPlacement(tx);
      const castleGrid = await loadKingdomGrid(region, kind, tx);
      const chunk = candidates
        .slice(start, start + INSERT_CHUNK_SIZE)
        .filter((candidate) => castleGrid.isClear(candidate.x, candidate.y));
      if (chunk.length === 0) return null;
      const rows = await tx
        .insert(nodes)
        .values(
          chunk.map((candidate) => ({
            category: region.category,
            subtype: candidate.subtype,
            tier: candidate.tier,
            spawnRegionId: region.id,
            nodeDefinitionId: candidate.definition.id,
            mapX: candidate.x,
            mapY: candidate.y,
            radius: candidate.radius,
            data: candidate.data,
            expiresAt: candidate.expiresAt,
          })),
        )
        .onConflictDoNothing()
        .returning({
          id: nodes.id,
          status: nodes.status,
          mapX: nodes.mapX,
          mapY: nodes.mapY,
        });
      return rows.length > 0 ? { chunk, rows } : null;
    });
    if (!batch) continue;
    created += batch.rows.length;
    broadcastSpawnedBatch(region, batch.chunk, batch.rows);
  }

  return created;
}

function broadcastSpawnedBatch(
  region: SpawnRegion,
  chunk: SpawnCandidate[],
  rows: InsertedNode[],
): void {
  const candidateByCoord = new Map(
    chunk.map((candidate) => [`${candidate.x},${candidate.y}`, candidate]),
  );
  const wire = [];
  for (const row of rows) {
    const candidate = candidateByCoord.get(`${row.mapX},${row.mapY}`);
    if (!candidate) continue;
    wire.push({
      id: row.id,
      category: region.category,
      subtype: candidate.subtype,
      tier: candidate.tier,
      status: row.status,
      mapX: row.mapX,
      mapY: row.mapY,
      radius: candidate.radius,
      data: candidate.data,
      name: candidate.definition.name,
      description: candidate.definition.description,
      modelKey: candidate.definition.modelKey,
    });
  }
  if (wire.length > 0) roomRegistry.broadcastNodesSpawned(wire);
}

type InsertedNode = {
  id: string;
  status: (typeof nodes.$inferSelect)["status"];
  mapX: number;
  mapY: number;
};

async function countActiveNodesInRegion(regionId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(nodes)
    .where(and(eq(nodes.spawnRegionId, regionId), eq(nodes.status, "active")));
  return row?.count ?? 0;
}

async function loadNodeGrid(
  region: SpawnRegion,
  kind: NodeKind,
): Promise<OccupancyGrid> {
  const pad = kind.minSpacing;
  const rows = await db
    .select({ x: nodes.mapX, y: nodes.mapY })
    .from(nodes)
    .where(
      and(
        eq(nodes.category, region.category),
        ne(nodes.status, "depleted"),
        between(nodes.mapX, region.minX - pad, region.maxX + pad),
        between(nodes.mapY, region.minY - pad, region.maxY + pad),
      ),
    );

  const grid = new OccupancyGrid(kind.minSpacing);
  for (const row of rows) grid.add(row.x, row.y);
  return grid;
}

async function loadKingdomGrid(
  region: SpawnRegion,
  kind: NodeKind,
  executor: MapExecutor = db,
): Promise<OccupancyGrid> {
  const pad = kind.kingdomSafeRadius;
  const rows = await executor
    .select({ x: kingdoms.mapX, y: kingdoms.mapY })
    .from(kingdoms)
    .where(
      and(
        between(kingdoms.mapX, region.minX - pad, region.maxX + pad),
        between(kingdoms.mapY, region.minY - pad, region.maxY + pad),
      ),
    );

  const flags = await executor
    .select({ x: allianceBuildings.mapX, y: allianceBuildings.mapY })
    .from(allianceBuildings)
    .where(
      and(
        between(allianceBuildings.mapX, region.minX - pad, region.maxX + pad),
        between(allianceBuildings.mapY, region.minY - pad, region.maxY + pad),
      ),
    );

  const grid = new OccupancyGrid(kind.kingdomSafeRadius);
  for (const row of rows) grid.add(row.x, row.y);
  for (const flag of flags) grid.add(flag.x, flag.y);
  return grid;
}

function pickWeighted(candidates: NodeDefinition[]): NodeDefinition | null {
  const totalWeight = candidates.reduce(
    (sum, candidate) => sum + candidate.spawnWeight,
    0,
  );
  if (totalWeight <= 0) return null;

  let roll = Math.random() * totalWeight;
  for (const candidate of candidates) {
    if (roll < candidate.spawnWeight) return candidate;
    roll -= candidate.spawnWeight;
  }
  return candidates[candidates.length - 1] ?? null;
}

function pickFreeCoord(
  region: SpawnRegion,
  nodeGrid: OccupancyGrid,
  kingdomGrid: OccupancyGrid,
): { x: number; y: number } | null {
  for (let i = 0; i < COORD_PICK_ATTEMPTS; i++) {
    const x = randomInt(region.minX, region.maxX + 1);
    const y = randomInt(region.minY, region.maxY + 1);
    if (nodeGrid.isClear(x, y) && kingdomGrid.isClear(x, y)) return { x, y };
  }
  return null;
}

class OccupancyGrid {
  private readonly cells = new Map<string, Array<{ x: number; y: number }>>();
  private readonly cellSize: number;

  constructor(private readonly radius: number) {
    this.cellSize = Math.max(1, radius);
  }

  add(x: number, y: number) {
    const key = this.keyFor(x, y);
    const bucket = this.cells.get(key);
    if (bucket) bucket.push({ x, y });
    else this.cells.set(key, [{ x, y }]);
  }

  isClear(x: number, y: number): boolean {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = this.cells.get(`${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (const point of bucket) {
          if (
            Math.abs(point.x - x) <= this.radius &&
            Math.abs(point.y - y) <= this.radius
          ) {
            return false;
          }
        }
      }
    }
    return true;
  }

  private keyFor(x: number, y: number): string {
    return `${Math.floor(x / this.cellSize)},${Math.floor(y / this.cellSize)}`;
  }
}
