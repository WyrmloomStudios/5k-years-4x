import { randomInt } from "node:crypto";
import { and, eq, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { marches, npcDefinitions, npcs } from "../db/schema.js";
import {
  NPC_KINGDOM_SAFE_RADIUS,
  NPC_LEASH_RADIUS,
  NPC_WANDER_BATCH,
  NPC_WANDER_CHANCE,
  NPC_WANDER_MIN_SPACING,
} from "../config/npc.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { isTileFree, type TileBuffers } from "./npc-spawner.job.js";

const WANDER_TILE_BUFFERS: TileBuffers = {
  kingdomSafeRadius: NPC_KINGDOM_SAFE_RADIUS,
  npcSpacing: NPC_WANDER_MIN_SPACING,
};

const CELL_PICK_ATTEMPTS = 6;

export interface WanderCandidate {
  id: string;
  mapX: number;
  mapY: number;
  homeX: number;
  homeY: number;
  roamRadius: number;
  roamSpeed: number;
}

export function pickWanderCell(
  npc: WanderCandidate,
  random: () => number = Math.random,
): { x: number; y: number } | null {
  const radius = Math.max(1, Math.min(npc.roamRadius, NPC_LEASH_RADIUS));
  for (let attempt = 0; attempt < CELL_PICK_ATTEMPTS; attempt++) {
    const x = npc.homeX + Math.round((random() * 2 - 1) * radius);
    const y = npc.homeY + Math.round((random() * 2 - 1) * radius);
    if (x === npc.mapX && y === npc.mapY) continue;
    if (Math.hypot(x - npc.homeX, y - npc.homeY) > radius) continue;
    return { x, y };
  }
  return null;
}

export function wanderDurationMs(
  from: { x: number; y: number },
  to: { x: number; y: number },
  tilesPerSecond: number,
): number {
  const speed = tilesPerSecond > 0 ? tilesPerSecond : 1;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.max(250, Math.round((distance / speed) * 1000));
}

export async function idleCandidates(
  now: Date,
  limit: number = NPC_WANDER_BATCH,
): Promise<WanderCandidate[]> {
  return db
    .select({
      id: npcs.id,
      mapX: npcs.mapX,
      mapY: npcs.mapY,
      homeX: npcs.homeX,
      homeY: npcs.homeY,
      roamRadius: npcDefinitions.roamRadius,
      roamSpeed: npcDefinitions.roamSpeed,
    })
    .from(npcs)
    .innerJoin(npcDefinitions, eq(npcDefinitions.id, npcs.npcDefinitionId))
    .where(
      and(
        eq(npcDefinitions.roams, true),
        eq(npcs.status, "idle"),
        or(isNull(npcs.inTransitUntil), lte(npcs.inTransitUntil, now)),
        sql`not exists (select 1 from ${marches} where ${marches.targetNpcId} = ${npcs.id} and ${marches.status} = 'marching')`,
      ),
    )
    .orderBy(sql`random()`)
    .limit(limit);
}

export async function wanderNpc(
  npc: WanderCandidate,
  now: Date = new Date(),
): Promise<{ x: number; y: number; durationMs: number } | null> {
  const cell = pickWanderCell(npc);
  if (!cell) return null;
  if (!(await isTileFree(cell.x, cell.y, WANDER_TILE_BUFFERS))) return null;

  const durationMs = wanderDurationMs({ x: npc.mapX, y: npc.mapY }, cell, npc.roamSpeed);
  const arrivesAt = new Date(now.getTime() + durationMs);
  let moved: { id: string }[];
  try {
    moved = await db
      .update(npcs)
      .set({ mapX: cell.x, mapY: cell.y, inTransitUntil: arrivesAt })
      .where(
        and(
          eq(npcs.id, npc.id),
          eq(npcs.status, "idle"),
          eq(npcs.mapX, npc.mapX),
          eq(npcs.mapY, npc.mapY),
          ne(npcs.status, "defeated"),
        ),
      )
      .returning({ id: npcs.id });
  } catch (error: any) {
    if (error?.code === "23505" || error?.cause?.code === "23505") return null;
    throw error;
  }
  if (moved.length === 0) return null;

  roomRegistry.broadcastNpcMoved(npc.id, cell.x, cell.y, durationMs);
  return { x: cell.x, y: cell.y, durationMs };
}

export async function runNpcWanderJob(): Promise<number> {
  const now = new Date();
  const candidates = await idleCandidates(now);
  let moved = 0;
  for (const npc of candidates) {
    if (randomInt(0, 1000) >= NPC_WANDER_CHANCE * 1000) continue;
    if (await wanderNpc(npc, now)) moved++;
  }
  return moved;
}
