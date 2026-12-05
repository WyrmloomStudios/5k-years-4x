import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
vi.mock("../schedulers/battle.scheduler.js", () => ({
  scheduleBattleTick: vi.fn(),
  cancelBattleSchedule: vi.fn(),
}));
vi.mock("../schedulers/march.scheduler.js", () => ({
  scheduleMarchArrival: vi.fn(),
  scheduleMarchReturn: vi.fn(),
  scheduleGatherComplete: vi.fn(),
  cancelMarchSchedule: vi.fn(),
}));

import {
  buildings,
  items,
  kingdomInventory,
  marches,
  marchTroops,
  nodeDefinitions,
  nodes,
  nodeSpawnRegions,
  troops,
  troopStats,
} from "../db/schema.js";
import {
  WILD_GATHER_SECONDS,
  WILD_TIER_EXTRA_CHARGES,
  rollWildYield,
  type WildNodeData,
} from "../config/wild.config.js";
import {
  CRAFTING_MATERIALS,
  MATERIAL_ITEMS,
  seedStaticItems,
} from "../db/seeds/item-seed.seed.js";
import { STATIC_WILD_DEFINITIONS } from "../db/seeds/wild-nodes.seed.js";
import { wildNodeKind } from "../nodes/kinds/wild.kind.js";
import { handleMarchArrival } from "../jobs/march.job.js";
import { scheduleGatherComplete } from "../schedulers/march.scheduler.js";
import { createKingdom, testDb } from "../test/db.js";
import { MarchService } from "./march.service.js";

let troopId: string;
let fixtureSeq = 0;

beforeAll(async () => {
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 50,
      woodCost: 1,
      stoneCost: 1,
      goldCost: 1,
      foodCost: 1,
      trainingSeconds: 1,
    })
    .returning();
  const [troop] = await testDb
    .insert(troops)
    .values({
      name: "Wild Test Infantry",
      faction: "human",
      type: "infantry",
      tier: 6_000_000 + Math.floor(Math.random() * 1_000_000),
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

beforeEach(async () => {
  await seedStaticItems(testDb);
  vi.mocked(scheduleGatherComplete).mockClear();
});

function farPosition(): { x: number; y: number } {
  return {
    x: 70_000 + Math.floor(Math.random() * 1_000_000),
    y: 70_000 + Math.floor(Math.random() * 1_000_000),
  };
}

async function createWild(
  position: { x: number; y: number },
  charges: number,
  yields: WildNodeData["yields"] = [{ itemKey: "rough_tin_ore", weight: 1 }],
  requires: WildNodeData["requires"] = null,
) {
  const seq = `${++fixtureSeq}_${Date.now()}`;
  const [region] = await testDb
    .insert(nodeSpawnRegions)
    .values({
      name: `Wild Region ${seq}`,
      category: "wild",
      minX: 0,
      minY: 0,
      maxX: 1000,
      maxY: 1000,
      targetDensity: 0,
      tierMin: 1,
      tierMax: 1,
    })
    .returning();
  const [definition] = await testDb
    .insert(nodeDefinitions)
    .values({
      key: `wild_def_${seq}`,
      name: "Tin Rock",
      modelKey: "wild_nodes/tin_rock",
      category: "wild",
      subtype: "tin_rock",
    })
    .returning();
  const data: WildNodeData = {
    skill: "mining",
    verb: "Mine",
    gatherSeconds: WILD_GATHER_SECONDS,
    charges,
    remainingCharges: charges,
    yields,
    requires,
  };
  const [node] = await testDb
    .insert(nodes)
    .values({
      category: "wild",
      subtype: "tin_rock",
      tier: 1,
      spawnRegionId: region!.id,
      nodeDefinitionId: definition!.id,
      mapX: position.x,
      mapY: position.y,
      data,
    })
    .returning();
  return node!;
}

async function arriveAt(
  kingdomId: string,
  nodeId: string,
  position: { x: number; y: number },
) {
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "gather",
      status: "marching",
      targetNodeId: nodeId,
      startX: position.x - 5,
      startY: position.y,
      endX: position.x,
      endY: position.y,
      speedUnitsPerSecond: 5,
      standoffRadius: 1,
      departedAt: new Date(Date.now() - 60_000),
      arrivesAt: new Date(Date.now() - 1_000),
    })
    .returning();
  await testDb
    .insert(marchTroops)
    .values({ marchId: march!.id, troopId, count: 10, woundedCount: 0 });
  await handleMarchArrival(march!.id);
  return march!.id;
}

async function marchRow(marchId: string) {
  const [row] = await testDb
    .select()
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!;
}

async function nodeRow(nodeId: string) {
  const [row] = await testDb.select().from(nodes).where(eq(nodes.id, nodeId));
  return row;
}

async function heldCount(kingdomId: string, key: string): Promise<number> {
  const [row] = await testDb
    .select({ quantity: kingdomInventory.quantity })
    .from(kingdomInventory)
    .innerJoin(items, eq(kingdomInventory.itemId, items.id))
    .where(and(eq(kingdomInventory.kingdomId, kingdomId), eq(items.key, key)));
  return row?.quantity ?? 0;
}

async function finishSwing(marchId: string) {
  await testDb
    .update(marches)
    .set({ gatherEndsAt: new Date(Date.now() - 1) })
    .where(eq(marches.id, marchId));
  await new MarchService(testDb).completeGathering(marchId);
}

describe("working a wild", () => {
  it("claims the wild on arrival and schedules the first gather", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 3);

    const marchId = await arriveAt(kingdom.id, wild.id, position);
    const march = await marchRow(marchId);

    expect(march.status).toBe("gathering");
    expect((await nodeRow(wild.id))!.occupiedByMarchId).toBe(marchId);
    const wait =
      march.gatherEndsAt!.getTime() - march.gatherStartedAt!.getTime();
    expect(wait).toBe(WILD_GATHER_SECONDS * 1000);
    expect(scheduleGatherComplete).toHaveBeenCalledWith(
      marchId,
      march.gatherEndsAt,
    );
  });

  it("puts one item straight into inventory per gather and counts down", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 3);
    const marchId = await arriveAt(kingdom.id, wild.id, position);

    await finishSwing(marchId);

    expect(await heldCount(kingdom.id, "rough_tin_ore")).toBe(1);
    const data = (await nodeRow(wild.id))!.data as WildNodeData;
    expect(data.remainingCharges).toBe(2);
    expect((await marchRow(marchId)).status).toBe("gathering");
  });

  it("does not gather before the swing finishes", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 3);
    const marchId = await arriveAt(kingdom.id, wild.id, position);

    await new MarchService(testDb).completeGathering(marchId);

    expect(await heldCount(kingdom.id, "rough_tin_ore")).toBe(0);
  });

  it("removes the emptied wild and leaves the march holding in place", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 2);
    const marchId = await arriveAt(kingdom.id, wild.id, position);

    await finishSwing(marchId);
    await finishSwing(marchId);

    expect(await heldCount(kingdom.id, "rough_tin_ore")).toBe(2);
    expect(await nodeRow(wild.id)).toBeUndefined();
    const march = await marchRow(marchId);
    expect(march.status).toBe("holding");
    expect(march.targetNodeId).toBeNull();
    expect(march.endX).toBe(position.x);
  });

  it("turns away a second march; first come owns it", async () => {
    const first = await createKingdom();
    const second = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 3);

    const firstMarch = await arriveAt(first.id, wild.id, position);
    const secondMarch = await arriveAt(second.id, wild.id, position);

    expect((await nodeRow(wild.id))!.occupiedByMarchId).toBe(firstMarch);
    expect((await marchRow(secondMarch)).status).toBe("holding");
  });

  it("is not sent home when gathering is refitted after a battle or restart", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 3);
    const marchId = await arriveAt(kingdom.id, wild.id, position);
    const before = await marchRow(marchId);

    await new MarchService(testDb).refitGathering(marchId);

    expect((await marchRow(marchId)).status).toBe("gathering");
    expect(scheduleGatherComplete).toHaveBeenLastCalledWith(
      marchId,
      before.gatherEndsAt,
    );
  });

  it("rolls mixed yields by weight", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const wild = await createWild(position, 6, [
      { itemKey: "scrap_cloth", weight: 1 },
      { itemKey: "scrap_linen", weight: 1 },
    ]);
    const marchId = await arriveAt(kingdom.id, wild.id, position);

    for (let swing = 0; swing < 6; swing++) await finishSwing(marchId);

    expect(
      (await heldCount(kingdom.id, "scrap_cloth")) +
        (await heldCount(kingdom.id, "scrap_linen")),
    ).toBe(6);
  });
});

describe("moving onto the next wild", () => {
  it("redirects a standing march onto a wild, which it claims on arrival", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const firstWild = await createWild(position, 1);
    const marchId = await arriveAt(kingdom.id, firstWild.id, position);
    await finishSwing(marchId);
    expect((await marchRow(marchId)).status).toBe("holding");

    const nextPosition = { x: position.x + 4, y: position.y };
    const nextWild = await createWild(nextPosition, 3);
    await new MarchService(testDb).moveMarch({
      marchId,
      kingdomId: kingdom.id,
      playerId: kingdom.playerId!,
      endX: nextPosition.x,
      endY: nextPosition.y,
      targetNodeId: nextWild.id,
    });
    const moving = await marchRow(marchId);
    expect(moving.status).toBe("marching");
    expect(moving.targetNodeId).toBe(nextWild.id);

    await testDb
      .update(marches)
      .set({ arrivesAt: new Date(Date.now() - 1) })
      .where(eq(marches.id, marchId));
    await handleMarchArrival(marchId);

    expect((await marchRow(marchId)).status).toBe("gathering");
    expect((await nodeRow(nextWild.id))!.occupiedByMarchId).toBe(marchId);
  });

  it("refuses a wild the kingdom's buildings do not unlock", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const spent = await createWild(position, 1);
    const marchId = await arriveAt(kingdom.id, spent.id, position);
    await finishSwing(marchId);
    const coalPosition = { x: position.x + 4, y: position.y };
    const coal = await createWild(coalPosition, 3, undefined, {
      building: "mine",
      level: 3,
      label: "Mine",
    });
    const move = () =>
      new MarchService(testDb).moveMarch({
        marchId,
        kingdomId: kingdom.id,
        playerId: kingdom.playerId!,
        endX: coalPosition.x,
        endY: coalPosition.y,
        targetNodeId: coal.id,
      });

    await expect(move()).rejects.toThrow("BUILDING_REQUIRED");

    await testDb
      .insert(buildings)
      .values({ kingdomId: kingdom.id, type: "mine", level: 3, x: 5, z: 5 });
    await move();

    expect((await marchRow(marchId)).targetNodeId).toBe(coal.id);
  });

  it("refuses a wild someone else is working", async () => {
    const owner = await createKingdom();
    const rival = await createKingdom();
    const position = farPosition();
    const contested = await createWild(position, 3);
    await arriveAt(owner.id, contested.id, position);

    const rivalPosition = { x: position.x - 6, y: position.y };
    const spent = await createWild(rivalPosition, 1);
    const rivalMarch = await arriveAt(rival.id, spent.id, rivalPosition);
    await finishSwing(rivalMarch);

    await expect(
      new MarchService(testDb).moveMarch({
        marchId: rivalMarch,
        kingdomId: rival.id,
        playerId: rival.playerId!,
        endX: position.x,
        endY: position.y,
        targetNodeId: contested.id,
      }),
    ).rejects.toThrow("NODE_OCCUPIED");
  });
});

describe("wild definitions", () => {
  it("only yield items that exist", () => {
    const keys = new Set(
      [...CRAFTING_MATERIALS, ...MATERIAL_ITEMS].map((item) => item.key),
    );
    for (const definition of STATIC_WILD_DEFINITIONS)
      for (const entry of definition.data.yields) {
        expect(keys, definition.key).toContain(entry.itemKey);
        expect(entry.iconKey, entry.itemKey).toMatch(/^items\/icons\//);
      }
  });

  it("spawn with charges in range plus the tier bonus", () => {
    const definition = STATIC_WILD_DEFINITIONS.find(
      (entry) => entry.subtype === "flax_patch",
    )!;
    const row = { ...definition, data: definition.data } as never;
    for (let roll = 0; roll < 30; roll++) {
      const spawned = wildNodeKind.buildSpawn(row, 2).data as WildNodeData;
      expect(spawned.charges).toBeGreaterThanOrEqual(
        definition.data.chargesMin + WILD_TIER_EXTRA_CHARGES[2],
      );
      expect(spawned.charges).toBeLessThanOrEqual(
        definition.data.chargesMax + WILD_TIER_EXTRA_CHARGES[2],
      );
      expect(spawned.remainingCharges).toBe(spawned.charges);
    }
  });

  it("weights yields", () => {
    const yields = [
      { itemKey: "a", weight: 3 },
      { itemKey: "b", weight: 1 },
    ];
    expect(rollWildYield(yields, () => 0)).toBe("a");
    expect(rollWildYield(yields, () => 0.74)).toBe("a");
    expect(rollWildYield(yields, () => 0.76)).toBe("b");
    expect(rollWildYield([], () => 0.5)).toBeNull();
  });
});
