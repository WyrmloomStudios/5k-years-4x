import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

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
  kingdoms,
  marches,
  marchTroops,
  nodeDefinitions,
  nodes,
  nodeSpawnRegions,
  troops,
  troopStats,
} from "../db/schema.js";
import type { ResourceNodeData } from "../config/resource-node.config.js";
import { MILLISECONDS_PER_HOUR } from "../config/gathering.config.js";
import { createKingdom, testDb } from "../test/db.js";
import { handleMarchArrival, handleMarchReturn } from "../jobs/march.job.js";
import { scheduleGatherComplete } from "../schedulers/march.scheduler.js";
import { MarchService } from "./march.service.js";
import { seedStaticItems } from "../db/seeds/item-seed.seed.js";
import { materialItemKey } from "../config/material.config.js";
import { items, kingdomInventory } from "../db/schema.js";
import {
  engageMarchWithMarch,
  findBattleIdByParticipant,
  getBattleState,
  resetInterruptedBattles,
  runBattleTick,
} from "./battle.service.js";

const TROOP_LOAD = 10;
let troopId: string;
let fixtureSeq = 0;

beforeAll(async () => {
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: TROOP_LOAD,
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
      name: "Gathering Test Infantry",
      faction: "human",
      type: "infantry",
      tier: 2_000 + Math.floor(Math.random() * 1_000_000),
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

function farPosition(): { x: number; y: number } {
  return {
    x: 50_000 + Math.floor(Math.random() * 1_000_000),
    y: 50_000 + Math.floor(Math.random() * 1_000_000),
  };
}

async function createResourceNode(
  position: { x: number; y: number },
  resourceKey: string,
  remainingAmount: number,
  gatherRate: number,
) {
  const seq = `${++fixtureSeq}_${Date.now()}`;
  const [region] = await testDb
    .insert(nodeSpawnRegions)
    .values({
      name: `Gathering Region ${seq}`,
      category: "resource",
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
      key: `gathering_def_${seq}`,
      name: "Gathering Node",
      modelKey: "resource_nodes/farmland",
      category: "resource",
      subtype: "farmland",
    })
    .returning();
  const data: ResourceNodeData = {
    resourceKey,
    totalAmount: remainingAmount,
    remainingAmount,
    gatherRate,
  };
  const [node] = await testDb
    .insert(nodes)
    .values({
      category: "resource",
      subtype: "farmland",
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

async function createGatherMarch(
  kingdomId: string,
  troopCount: number,
  nodeId: string,
  position: { x: number; y: number },
) {
  const departedAt = new Date(Date.now() - 60_000);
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
      departedAt,
      arrivesAt: new Date(Date.now() - 1_000),
    })
    .returning();
  await testDb.insert(marchTroops).values({
    marchId: march!.id,
    troopId,
    count: troopCount,
    woundedCount: 0,
  });
  return march!;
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
  return row!;
}

async function kingdomRow(kingdomId: string) {
  const [row] = await testDb
    .select()
    .from(kingdoms)
    .where(eq(kingdoms.id, kingdomId));
  return row!;
}

async function rewindGathering(marchId: string, hours: number) {
  const march = await marchRow(marchId);
  const shift = hours * MILLISECONDS_PER_HOUR;
  await testDb
    .update(marches)
    .set({
      gatherStartedAt: new Date(march.gatherStartedAt!.getTime() - shift),
      gatherEndsAt: new Date(march.gatherEndsAt!.getTime() - shift),
    })
    .where(eq(marches.id, marchId));
}

async function rewindReturn(marchId: string) {
  const past = new Date(Date.now() - 1_000);
  await testDb
    .update(marches)
    .set({ arrivesAt: past, returnsAt: past })
    .where(eq(marches.id, marchId));
}

describe("gathering a resource node", () => {
  it("starts gathering on arrival, aiming to fill the march's load", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    vi.mocked(scheduleGatherComplete).mockClear();

    await handleMarchArrival(march.id);

    const gathering = await marchRow(march.id);
    expect(gathering.status).toBe("gathering");
    expect(gathering.cargoResource).toBe("food");
    expect(gathering.gatherTarget).toBe(100 * TROOP_LOAD);
    expect(gathering.gatherRatePerHour).toBe(1_200);
    const expectedMs = (1_000 / 1_200) * MILLISECONDS_PER_HOUR;
    expect(
      gathering.gatherEndsAt!.getTime() - gathering.gatherStartedAt!.getTime(),
    ).toBeCloseTo(expectedMs, -2);
    expect(vi.mocked(scheduleGatherComplete)).toHaveBeenCalledWith(
      march.id,
      gathering.gatherEndsAt,
    );
    expect((await nodeRow(node.id)).occupiedByMarchId).toBe(march.id);
  });

  it("weighs heavier resources: the same march carries less stone than food", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "stone", 50_000, 900);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);

    await handleMarchArrival(march.id);

    expect((await marchRow(march.id)).gatherTarget).toBe(
      Math.floor((100 * TROOP_LOAD) / 1.5),
    );
  });

  it("only takes what a nearly empty node has left", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 300, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);

    await handleMarchArrival(march.id);

    expect((await marchRow(march.id)).gatherTarget).toBe(300);
  });

  it("fills up, heads home, and credits the kingdom when it arrives", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 2);

    await new MarchService(testDb).completeGathering(march.id);

    const returning = await marchRow(march.id);
    expect(returning.status).toBe("returning");
    expect(returning.cargoAmount).toBe(1_000);
    expect(returning.gatherStartedAt).toBeNull();
    const drained = await nodeRow(node.id);
    expect((drained.data as ResourceNodeData).remainingAmount).toBe(49_000);
    expect(drained.occupiedByMarchId).toBeNull();

    const foodBefore = (await kingdomRow(kingdom.id)).food;
    await rewindReturn(march.id);
    await handleMarchReturn(march.id);

    expect((await kingdomRow(kingdom.id)).food).toBe(foodBefore + 1_000);
    const home = await marchRow(march.id);
    expect(home.status).toBe("arrived");
    expect(home.cargoAmount).toBe(0);
  });

  it("does not finish early when the timer fires before the gather is done", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);

    await new MarchService(testDb).completeGathering(march.id);

    expect((await marchRow(march.id)).status).toBe("gathering");
  });

  it("brings home only what was gathered so far when recalled early", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 0.25);

    await new MarchService(testDb).recallMarch({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
    });

    const returning = await marchRow(march.id);
    expect(returning.status).toBe("returning");
    expect(returning.cargoAmount).toBe(300);
    expect(
      ((await nodeRow(node.id)).data as ResourceNodeData).remainingAmount,
    ).toBe(49_700);
  });

  it("does not credit a load twice when it was plundered on the way home", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 2);
    await new MarchService(testDb).completeGathering(march.id);
    await rewindReturn(march.id);
    const staleSnapshot = await marchRow(march.id);
    await testDb
      .update(marches)
      .set({ cargoAmount: 0, cargoResource: null })
      .where(eq(marches.id, march.id));
    const foodBefore = (await kingdomRow(kingdom.id)).food;

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(staleSnapshot as any);
    await handleMarchReturn(march.id);
    findMarch.mockRestore();

    expect((await kingdomRow(kingdom.id)).food).toBe(foodBefore);
    expect((await marchRow(march.id)).status).toBe("arrived");
  });
});

describe("gathering under races and failures", () => {
  it("a recall that read the march before it was plundered cannot drain the node again", async () => {
    const kingdom = await createKingdom();
    const raider = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 0.25);
    const beforePlunder = await marchRow(march.id);

    const plunder = await new MarchService(testDb).surrenderCargo(
      march.id,
      raider.id,
    );
    expect(plunder).toEqual({ resource: "food", amount: 300, materials: {} });

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(beforePlunder as any);
    await new MarchService(testDb).recallMarch({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
    });
    findMarch.mockRestore();

    expect(
      ((await nodeRow(node.id)).data as ResourceNodeData).remainingAmount,
    ).toBe(49_700);
    expect((await marchRow(march.id)).cargoAmount).toBe(0);
  });

  it("a completion that read the gather before it was shrunk delivers only the shrunk load", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 2);
    const beforeRefit = await marchRow(march.id);
    await testDb
      .update(marchTroops)
      .set({ count: 10 })
      .where(eq(marchTroops.marchId, march.id));
    await new MarchService(testDb).refitGathering(march.id);

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(beforeRefit as any);
    await new MarchService(testDb).completeGathering(march.id);
    findMarch.mockRestore();

    expect((await marchRow(march.id)).cargoAmount).toBe(10 * TROOP_LOAD);
    expect(
      ((await nodeRow(node.id)).data as ResourceNodeData).remainingAmount,
    ).toBe(50_000 - 10 * TROOP_LOAD);
  });

  it("a wiped-out gatherer refits to an empty load", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await testDb
      .update(marchTroops)
      .set({ count: 0 })
      .where(eq(marchTroops.marchId, march.id));

    await new MarchService(testDb).refitGathering(march.id);

    expect((await marchRow(march.id)).gatherTarget).toBe(0);
  });

  it("a move that read the march before it started gathering still settles the gather", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    const beforeArrival = await marchRow(march.id);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 0.25);

    const findMarch = vi
      .spyOn(testDb.query.marches, "findFirst")
      .mockResolvedValueOnce(beforeArrival as any);
    await new MarchService(testDb).moveMarch({
      marchId: march.id,
      kingdomId: kingdom.id,
      playerId: kingdom.playerId!,
      endX: position.x + 40,
      endY: position.y + 40,
    });
    findMarch.mockRestore();

    const moved = await marchRow(march.id);
    expect(moved.status).toBe("marching");
    expect(moved.gatherStartedAt).toBeNull();
    expect(moved.cargoAmount).toBe(300);
    expect(
      ((await nodeRow(node.id)).data as ResourceNodeData).remainingAmount,
    ).toBe(49_700);
  });

  it("a rejected move leaves the gather running", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 0.25);

    await expect(
      new MarchService(testDb).moveMarch({
        marchId: march.id,
        kingdomId: kingdom.id,
        playerId: kingdom.playerId!,
        endX: position.x,
        endY: position.y,
      }),
    ).rejects.toThrow("TOO_CLOSE");

    const gathering = await marchRow(march.id);
    expect(gathering.status).toBe("gathering");
    expect(gathering.gatherStartedAt).not.toBeNull();
    expect(gathering.cargoAmount).toBe(0);
    expect(
      ((await nodeRow(node.id)).data as ResourceNodeData).remainingAmount,
    ).toBe(50_000);
  });

  it("shrinks the gather when the march loses troops", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await testDb
      .update(marchTroops)
      .set({ count: 10 })
      .where(eq(marchTroops.marchId, march.id));

    await new MarchService(testDb).refitGathering(march.id);

    const refitted = await marchRow(march.id);
    expect(refitted.gatherTarget).toBe(10 * TROOP_LOAD);
    const expectedMs = ((10 * TROOP_LOAD) / 1_200) * MILLISECONDS_PER_HOUR;
    expect(
      refitted.gatherEndsAt!.getTime() - refitted.gatherStartedAt!.getTime(),
    ).toBeCloseTo(expectedMs, -2);
  });

  it("does not resume a gather that was already settled when the server stopped", async () => {
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 100, node.id, position);
    await handleMarchArrival(march.id);
    await testDb
      .update(marches)
      .set({
        status: "battling",
        gatherStartedAt: null,
        gatherEndsAt: null,
        gatherTarget: null,
        gatherRatePerHour: null,
      })
      .where(eq(marches.id, march.id));

    await resetInterruptedBattles();

    expect((await marchRow(march.id)).status).toBe("holding");
    expect((await nodeRow(node.id)).occupiedByMarchId).toBeNull();
  });
});

describe("plundering a gatherer", () => {
  it("hands what the defeated gatherer had collected to the kingdom that beat it", async () => {
    const gatherer = await createKingdom();
    const raider = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const gatherMarch = await createGatherMarch(
      gatherer.id,
      10,
      node.id,
      position,
    );
    await handleMarchArrival(gatherMarch.id);
    await rewindGathering(gatherMarch.id, 0.25);

    const [raid] = await testDb
      .insert(marches)
      .values({
        attackerKingdomId: raider.id,
        type: "attack",
        status: "holding",
        startX: position.x,
        startY: position.y,
        endX: position.x,
        endY: position.y,
        speedUnitsPerSecond: 5,
        standoffRadius: 1,
        departedAt: new Date(),
        arrivesAt: new Date(),
      })
      .returning();
    await testDb
      .insert(marchTroops)
      .values({ marchId: raid!.id, troopId, count: 2_000, woundedCount: 0 });
    const raiderFoodBefore = (await kingdomRow(raider.id)).food;

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: raid!.id,
      defenderMarchId: gatherMarch.id,
    }))!;
    for (let turn = 0; turn < 200 && getBattleState(battleId); turn++) {
      await runBattleTick(battleId);
    }

    expect(findBattleIdByParticipant(gatherMarch.id)).toBeUndefined();
    const broken = await marchRow(gatherMarch.id);
    expect(broken.status).toBe("broken");
    expect(broken.cargoAmount).toBe(0);
    expect((await kingdomRow(raider.id)).food).toBe(raiderFoodBefore + 100);
  });
});

async function materialCount(
  kingdomId: string,
  itemKey: string,
): Promise<number> {
  const [row] = await testDb
    .select({ quantity: kingdomInventory.quantity })
    .from(kingdomInventory)
    .innerJoin(items, eq(items.id, kingdomInventory.itemId))
    .where(
      and(eq(kingdomInventory.kingdomId, kingdomId), eq(items.key, itemKey)),
    );
  return row?.quantity ?? 0;
}

const alwaysLowest = () => 0;
const SALVAGED_HIDE = materialItemKey("farmland", "salvaged");

describe("raw materials from gathering", () => {
  it("brings one material per 2,500 gathered home with the resources", async () => {
    await seedStaticItems(testDb);
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 12_000);
    const march = await createGatherMarch(kingdom.id, 1_000, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 2);

    await new MarchService(testDb, alwaysLowest).completeGathering(march.id);

    const returning = await marchRow(march.id);
    expect(returning.cargoAmount).toBe(10_000);
    expect(returning.cargoMaterials).toEqual({ [SALVAGED_HIDE]: 4 });

    await rewindReturn(march.id);
    await handleMarchReturn(march.id);

    expect(await materialCount(kingdom.id, SALVAGED_HIDE)).toBe(4);
    expect((await marchRow(march.id)).cargoMaterials).toEqual({});
  });

  it("gives nothing for a short trip under the first threshold", async () => {
    await seedStaticItems(testDb);
    const kingdom = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 1_200);
    const march = await createGatherMarch(kingdom.id, 1_000, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 0.25);

    await new MarchService(testDb, alwaysLowest).recallMarch({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
    });

    expect((await marchRow(march.id)).cargoMaterials).toEqual({});
  });

  it("hands the materials to whoever plunders the march", async () => {
    await seedStaticItems(testDb);
    const kingdom = await createKingdom();
    const raider = await createKingdom();
    const position = farPosition();
    const node = await createResourceNode(position, "food", 50_000, 12_000);
    const march = await createGatherMarch(kingdom.id, 1_000, node.id, position);
    await handleMarchArrival(march.id);
    await rewindGathering(march.id, 2);

    const plunder = await new MarchService(testDb, alwaysLowest).surrenderCargo(
      march.id,
      raider.id,
    );

    expect(plunder).toEqual({
      resource: "food",
      amount: 10_000,
      materials: { [SALVAGED_HIDE]: 4 },
    });
    expect(await materialCount(raider.id, SALVAGED_HIDE)).toBe(4);
    expect(await materialCount(kingdom.id, SALVAGED_HIDE)).toBe(0);
    expect((await marchRow(march.id)).cargoMaterials).toEqual({});
  });
});
