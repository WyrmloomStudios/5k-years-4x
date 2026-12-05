import { and, between, ne, sql, type SQL } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { allianceBuildings, kingdoms, nodes, npcs } from "../db/schema.js";
import {
  KINGDOM_CLEAR_RADIUS,
  KINGDOM_MIN_SPACING,
  KINGDOM_PLACEMENT_ATTEMPTS,
  MAP_LOCK_ATTEMPTS,
  MAP_LOCK_RETRY_MS,
  WORLD_MAP_SIZE,
} from "../config/kingdom.config.js";

type Point = { x: number; y: number };

export type MapExecutor = Pick<DB, "select" | "execute">;

const MAP_PLACEMENT_LOCK_KEY = 5_000_421;

interface Obstacles {
  things: Point[];
  castles: Point[];
}

export async function lockMapPlacement(executor: MapExecutor): Promise<void> {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(${MAP_PLACEMENT_LOCK_KEY})`,
  );
}

type MapTransaction = Parameters<Parameters<DB["transaction"]>[0]>[0];

const MAP_BUSY = Symbol("map-busy");

export async function withMapPlacementLock<T>(
  database: DB,
  work: (tx: MapTransaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < MAP_LOCK_ATTEMPTS; attempt++) {
    const result = await database.transaction(async (tx) => {
      const locked = await tx.execute<{ locked: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(${MAP_PLACEMENT_LOCK_KEY}) AS locked`,
      );
      if (!locked.rows[0]?.locked) return MAP_BUSY;
      return work(tx);
    });
    if (result !== MAP_BUSY) return result as T;
    await new Promise((resolve) => setTimeout(resolve, MAP_LOCK_RETRY_MS));
  }
  throw new Error("MAP_BUSY");
}

function boxed(
  column: { mapX: any; mapY: any },
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): SQL {
  return and(
    between(column.mapX, Math.floor(minX), Math.ceil(maxX)),
    between(column.mapY, Math.floor(minY), Math.ceil(maxY)),
  )!;
}

async function castlesInBox(
  executor: MapExecutor,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  ignoreKingdomId?: string,
): Promise<Point[]> {
  const box = boxed(kingdoms, minX, minY, maxX, maxY);
  return executor
    .select({ x: kingdoms.mapX, y: kingdoms.mapY })
    .from(kingdoms)
    .where(ignoreKingdomId ? and(box, ne(kingdoms.id, ignoreKingdomId)) : box);
}

async function loadObstacles(
  executor: MapExecutor,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  ignoreKingdomId?: string,
): Promise<Obstacles> {
  const pad = KINGDOM_MIN_SPACING;
  const left = minX - pad;
  const bottom = minY - pad;
  const right = maxX + pad;
  const top = maxY + pad;

  const [nodeRows, npcRows, buildingRows, castleRows] = await Promise.all([
    executor
      .select({ x: nodes.mapX, y: nodes.mapY })
      .from(nodes)
      .where(boxed(nodes, left, bottom, right, top)),
    executor
      .select({ x: npcs.mapX, y: npcs.mapY })
      .from(npcs)
      .where(
        and(boxed(npcs, left, bottom, right, top), ne(npcs.status, "defeated")),
      ),
    executor
      .select({ x: allianceBuildings.mapX, y: allianceBuildings.mapY })
      .from(allianceBuildings)
      .where(boxed(allianceBuildings, left, bottom, right, top)),
    castlesInBox(executor, left, bottom, right, top, ignoreKingdomId),
  ]);
  return {
    things: [...nodeRows, ...npcRows, ...buildingRows],
    castles: castleRows,
  };
}

function isClear(spot: Point, obstacles: Obstacles): boolean {
  for (const thing of obstacles.things)
    if (Math.hypot(thing.x - spot.x, thing.y - spot.y) < KINGDOM_CLEAR_RADIUS)
      return false;
  for (const castle of obstacles.castles)
    if (Math.hypot(castle.x - spot.x, castle.y - spot.y) < KINGDOM_MIN_SPACING)
      return false;
  return true;
}

function insideMap(spot: Point): boolean {
  return (
    spot.x >= 0 &&
    spot.y >= 0 &&
    spot.x < WORLD_MAP_SIZE &&
    spot.y < WORLD_MAP_SIZE
  );
}

export async function filterClearOfCastles<T extends Point>(
  executor: MapExecutor,
  spots: T[],
  radius: number,
): Promise<T[]> {
  if (spots.length === 0) return spots;
  const xs = spots.map((spot) => spot.x);
  const ys = spots.map((spot) => spot.y);
  const castles = await castlesInBox(
    executor,
    Math.min(...xs) - radius,
    Math.min(...ys) - radius,
    Math.max(...xs) + radius,
    Math.max(...ys) + radius,
  );
  return spots.filter((spot) =>
    castles.every(
      (castle) => Math.hypot(castle.x - spot.x, castle.y - spot.y) >= radius,
    ),
  );
}

export async function isClearOfCastles(
  executor: MapExecutor,
  spot: Point,
  radius: number,
): Promise<boolean> {
  return (await filterClearOfCastles(executor, [spot], radius)).length > 0;
}

export async function isKingdomSpotClear(
  executor: MapExecutor,
  spot: Point,
  ignoreKingdomId?: string,
): Promise<boolean> {
  const obstacles = await loadObstacles(
    executor,
    spot.x,
    spot.y,
    spot.x,
    spot.y,
    ignoreKingdomId,
  );
  return isClear(spot, obstacles);
}

export async function findKingdomSpotNear(
  executor: MapExecutor,
  near: Point,
  searchRadius: number,
  ignoreKingdomId?: string,
): Promise<Point | null> {
  const obstacles = await loadObstacles(
    executor,
    near.x - searchRadius,
    near.y - searchRadius,
    near.x + searchRadius,
    near.y + searchRadius,
    ignoreKingdomId,
  );
  const candidates: (Point & { distance: number })[] = [];
  for (let offsetX = -searchRadius; offsetX <= searchRadius; offsetX++)
    for (let offsetY = -searchRadius; offsetY <= searchRadius; offsetY++) {
      const distance = Math.hypot(offsetX, offsetY);
      if (distance > searchRadius) continue;
      candidates.push({ x: near.x + offsetX, y: near.y + offsetY, distance });
    }
  candidates.sort((first, second) => first.distance - second.distance);
  for (const candidate of candidates) {
    const spot = { x: candidate.x, y: candidate.y };
    if (insideMap(spot) && isClear(spot, obstacles)) return spot;
  }
  return null;
}

export async function findRandomKingdomSpot(
  executor: MapExecutor,
): Promise<Point | null> {
  for (let attempt = 0; attempt < KINGDOM_PLACEMENT_ATTEMPTS; attempt++) {
    const spot = {
      x: Math.floor(Math.random() * WORLD_MAP_SIZE),
      y: Math.floor(Math.random() * WORLD_MAP_SIZE),
    };
    const obstacles = await loadObstacles(
      executor,
      spot.x,
      spot.y,
      spot.x,
      spot.y,
    );
    if (isClear(spot, obstacles)) return spot;
  }
  return null;
}
