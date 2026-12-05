import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});

import { NPC_LEASH_RADIUS } from "../config/npc.config.js";
import { npcs } from "../db/schema.js";
import { seedNpcDefinitions } from "../db/seeds/npc-definitions.seed.js";
import { seedStaticTroops } from "../db/seeds/static-troops.seed.js";
import { seedNpcSpawnRegions } from "../db/seeds/npc-spawn-regions.seed.js";
import { roomRegistry } from "../registry/room.registry.js";
import { createKingdom, testDb } from "../test/db.js";
import { spawnNpcFromDefinition } from "./npc-spawner.job.js";
import {
  idleCandidates,
  pickWanderCell,
  wanderDurationMs,
  wanderNpc,
  type WanderCandidate,
} from "./npc-wander.job.js";

async function spawnCandidate(definitionKey: string): Promise<WanderCandidate & { key: string }> {
  await createKingdom();
  const spawned = await spawnNpcFromDefinition({
    definitionKey,
    nearX: 400 + Math.floor(Math.random() * 200),
    nearY: 400 + Math.floor(Math.random() * 200),
  });
  expect(spawned).not.toBeNull();
  const [row] = await testDb.select().from(npcs).where(eq(npcs.id, spawned!.id));
  return {
    id: row!.id,
    mapX: row!.mapX,
    mapY: row!.mapY,
    homeX: row!.homeX,
    homeY: row!.homeY,
    roamRadius: 4,
    roamSpeed: 0.6,
    key: definitionKey,
  };
}

describe("npc wander", () => {
  beforeAll(async () => {
    await seedStaticTroops(testDb);
    await seedNpcDefinitions(testDb);
    await seedNpcSpawnRegions(testDb);
  });

  it("picks cells inside the roam radius and never the current cell", () => {
    const npc = { id: "n", mapX: 100, mapY: 100, homeX: 100, homeY: 100, roamRadius: 3, roamSpeed: 1 };
    for (let i = 0; i < 200; i++) {
      const cell = pickWanderCell(npc);
      if (!cell) continue;
      expect(Math.hypot(cell.x - 100, cell.y - 100)).toBeLessThanOrEqual(Math.min(3, NPC_LEASH_RADIUS));
      expect(cell).not.toEqual({ x: 100, y: 100 });
    }
  });

  it("times the stroll from the definition's speed", () => {
    expect(wanderDurationMs({ x: 0, y: 0 }, { x: 3, y: 4 }, 0.5)).toBe(10_000);
  });

  it("only offers roaming definitions as candidates", async () => {
    const horde = await spawnCandidate("barbarian_horde");
    const dummy = await spawnCandidate("training_dummy");

    const candidates = await idleCandidates(new Date(), 10_000);
    const ids = candidates.map((candidate) => candidate.id);
    expect(ids).toContain(horde.id);
    expect(ids).not.toContain(dummy.id);
  });

  it("moves an idle npc, marks it in transit and tells the room", async () => {
    const horde = await spawnCandidate("barbarian_horde");
    const broadcast = vi
      .spyOn(roomRegistry, "broadcastNpcMoved")
      .mockImplementation(() => {});

    let result = null;
    for (let attempt = 0; attempt < 10 && !result; attempt++) {
      result = await wanderNpc(horde);
    }
    expect(result).not.toBeNull();
    const [after] = await testDb.select().from(npcs).where(eq(npcs.id, horde.id));
    expect({ x: after!.mapX, y: after!.mapY }).toEqual({ x: result!.x, y: result!.y });
    expect(after!.inTransitUntil!.getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(broadcast).toHaveBeenCalledWith(horde.id, result!.x, result!.y, result!.durationMs);
    broadcast.mockRestore();
  });
});
