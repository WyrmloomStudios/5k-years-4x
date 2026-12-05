import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  commanders,
  kingdomCommanders,
  kingdomTroops,
  marches,
  marchTroops,
  nodeDefinitions,
  nodes,
  nodeSpawnRegions,
  troops,
  troopStats,
} from "../db/schema.js";
import { allyKingdoms, createKingdom, testDb } from "../test/db.js";
import { cancelMarchSchedule } from "../schedulers/march.scheduler.js";
import { MarchService } from "./march.service.js";

const svc = new MarchService(testDb);

let troopId: string;

beforeAll(async () => {
  const [existing] = await testDb.select().from(troops).limit(1);
  if (existing) {
    troopId = existing.id;
    return;
  }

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
      name: "Test Infantry",
      faction: "orc",
      type: "infantry",
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

let cmdrSeq = 0;

async function createCatalogCommander() {
  const [row] = await testDb
    .insert(commanders)
    .values({
      name: `March Test Cmdr ${++cmdrSeq}`,
      type: ["infantry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: [],
      strength: 1,
      dexterity: 1,
      agility: 1,
      intelligence: 1,
      siege: 1,
      leadership: 1,
    })
    .returning();
  return row!;
}

async function addCommander(kingdomId: string) {
  const commander = await createCatalogCommander();
  await testDb.insert(kingdomCommanders).values({
    kingdomId,
    commanderId: commander.id,
    marchIconKey: "x",
  });
  return commander.id;
}

async function armKingdom(kingdomId: string, count: number) {
  await testDb.insert(kingdomTroops).values({ kingdomId, troopId, count });
  return addCommander(kingdomId);
}

async function createNode(x?: number, y?: number) {
  const seq = ++cmdrSeq;
  const [region] = await testDb
    .insert(nodeSpawnRegions)
    .values({
      name: `March Test Region ${seq}`,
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
      key: `march_test_def_${seq}_${Date.now()}`,
      name: "Test Farmland",
      modelKey: "resource_nodes/farmland",
      category: "resource",
      subtype: "farmland",
    })
    .returning();
  const [node] = await testDb
    .insert(nodes)
    .values({
      category: "resource",
      subtype: "farmland",
      tier: 1,
      spawnRegionId: region!.id,
      nodeDefinitionId: definition!.id,
      mapX: x ?? 10_000 + Math.floor(Math.random() * 1_000_000),
      mapY: y ?? 10_000 + Math.floor(Math.random() * 1_000_000),
    })
    .returning();
  return node!;
}

async function ownedCount(kingdomId: string): Promise<number> {
  const [row] = await testDb
    .select({ count: kingdomTroops.count })
    .from(kingdomTroops)
    .where(
      and(
        eq(kingdomTroops.kingdomId, kingdomId),
        eq(kingdomTroops.troopId, troopId),
      ),
    );
  return row?.count ?? -1;
}

describe("MarchService.sendMarch", () => {
  it("deducts troops and writes march + march_troops rows", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);

    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 200,
      endY: kingdom.mapY,
      commanderId,
      troops: { [troopId]: 40 },
    });
    cancelMarchSchedule(res.marchId);

    expect(res.marchId).toBeTruthy();
    expect(await ownedCount(kingdom.id)).toBe(60);

    const rows = await testDb
      .select()
      .from(marchTroops)
      .where(eq(marchTroops.marchId, res.marchId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(40);
    expect(rows[0]!.woundedCount).toBe(0);
  });

  it("an all-spearmen march travels at a real speed", async () => {
    let [spearmen] = await testDb
      .select()
      .from(troops)
      .where(eq(troops.type, "spearmen"))
      .limit(1);
    if (!spearmen) {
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
      [spearmen] = await testDb
        .insert(troops)
        .values({
          name: "Test Spearmen",
          faction: "orc",
          type: "spearmen",
          troopStatsId: stats!.id,
        })
        .returning();
    }
    const kingdom = await createKingdom();
    await testDb
      .insert(kingdomTroops)
      .values({ kingdomId: kingdom.id, troopId: spearmen!.id, count: 10 });
    const commanderId = await addCommander(kingdom.id);

    const before = Date.now();
    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 200,
      endY: kingdom.mapY,
      commanderId,
      troops: { [spearmen!.id]: 10 },
    });
    cancelMarchSchedule(res.marchId);

    const [march] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, res.marchId));
    expect(Number.isFinite(march!.speedUnitsPerSecond)).toBe(true);
    expect(march!.arrivesAt.getTime() - before).toBeGreaterThan(1000);
  });

  it("rejects an insufficient request without deducting anything", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 10);

    await expect(
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: kingdom.mapX + 200,
        endY: kingdom.mapY,
        commanderId,
        troops: { [troopId]: 50 },
      }),
    ).rejects.toThrow("NOT_ENOUGH_TROOPS");

    expect(await ownedCount(kingdom.id)).toBe(10);
  });

  it("lets only one of two simultaneous sends with swapped commanders through", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);
    const lieutenantId = await addCommander(kingdom.id);

    const outcomes = await Promise.allSettled([
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: kingdom.mapX + 200,
        endY: kingdom.mapY,
        commanderId,
        lieutenantId,
        troops: { [troopId]: 10 },
      }),
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: kingdom.mapX + 300,
        endY: kingdom.mapY,
        commanderId: lieutenantId,
        lieutenantId: commanderId,
        troops: { [troopId]: 10 },
      }),
    ]);

    const sent = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const refused = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(sent).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason.message).toBe(
      "COMMANDER_BUSY",
    );
    for (const outcome of sent) {
      cancelMarchSchedule(
        (outcome as PromiseFulfilledResult<{ marchId: string }>).value.marchId,
      );
    }
    expect(await ownedCount(kingdom.id)).toBe(90);
  });

  it("rejects a commander already leading a live march", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);

    const first = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 200,
      endY: kingdom.mapY,
      commanderId,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(first.marchId);

    await expect(
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: kingdom.mapX + 300,
        endY: kingdom.mapY,
        commanderId,
        troops: { [troopId]: 10 },
      }),
    ).rejects.toThrow("COMMANDER_BUSY");
  });

  it("sends a gather march parked on the node with type gather", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);
    const node = await createNode();

    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: 0,
      endY: 0,
      commanderId,
      targetNodeId: node.id,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(res.marchId);

    const [march] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, res.marchId));
    expect(march!.type).toBe("gather");
    expect(march!.targetNodeId).toBe(node.id);
    expect(march!.endX).toBe(node.mapX);
    expect(march!.endY).toBe(node.mapY);
  });

  it("rejects sending to an occupied node", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);
    const occupant = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 200,
      endY: kingdom.mapY,
      commanderId,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(occupant.marchId);

    const node = await createNode();
    await testDb
      .update(nodes)
      .set({ occupiedByMarchId: occupant.marchId })
      .where(eq(nodes.id, node.id));

    const secondCommanderId = await addCommander(kingdom.id);
    await expect(
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: 0,
        endY: 0,
        commanderId: secondCommanderId,
        targetNodeId: node.id,
        troops: { [troopId]: 10 },
      }),
    ).rejects.toThrow("NODE_OCCUPIED");
  });

  it("recalling a gathering march releases its node", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);
    const node = await createNode();

    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: 0,
      endY: 0,
      commanderId,
      targetNodeId: node.id,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(res.marchId);

    await testDb
      .update(nodes)
      .set({ occupiedByMarchId: res.marchId })
      .where(eq(nodes.id, node.id));
    await testDb
      .update(marches)
      .set({ status: "gathering" })
      .where(eq(marches.id, res.marchId));

    await svc.recallMarch({
      kingdomId: kingdom.id,
      marchId: res.marchId,
      playerId: kingdom.playerId!,
    });
    cancelMarchSchedule(res.marchId);

    const [freedNode] = await testDb
      .select()
      .from(nodes)
      .where(eq(nodes.id, node.id));
    expect(freedNode!.occupiedByMarchId).toBeNull();

    const [march] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, res.marchId));
    expect(march!.status).toBe("returning");
    expect(march!.targetNodeId).toBeNull();
  });

  it("getActiveMarches filters out arrived marches in SQL", async () => {
    const kingdom = await createKingdom();
    const commanderId = await armKingdom(kingdom.id, 100);

    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 200,
      endY: kingdom.mapY,
      commanderId,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(res.marchId);

    expect(await svc.getActiveMarches(kingdom.id)).toHaveLength(1);

    await testDb
      .update(marches)
      .set({ status: "arrived" })
      .where(eq(marches.id, res.marchId));

    expect(await svc.getActiveMarches(kingdom.id)).toHaveLength(0);
  });
});

describe("MarchService against allies", () => {
  it("refuses to attack an allied kingdom", async () => {
    const kingdom = await createKingdom();
    const ally = await createKingdom();
    await allyKingdoms(kingdom, ally);
    const commanderId = await armKingdom(kingdom.id, 100);

    await expect(
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: ally.mapX,
        endY: ally.mapY,
        targetKingdomId: ally.id,
        commanderId,
        troops: { [troopId]: 10 },
      }),
    ).rejects.toThrow("INVALID_TARGET");
    expect(await ownedCount(kingdom.id)).toBe(100);
  });

  it("refuses to attack an ally's march", async () => {
    const kingdom = await createKingdom();
    const ally = await createKingdom();
    await allyKingdoms(kingdom, ally);
    const commanderId = await armKingdom(kingdom.id, 100);
    const allyCommanderId = await armKingdom(ally.id, 100);
    const allyMarch = await svc.sendMarch({
      kingdomId: ally.id,
      endX: ally.mapX + 300,
      endY: ally.mapY,
      commanderId: allyCommanderId,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(allyMarch.marchId);

    await expect(
      svc.sendMarch({
        kingdomId: kingdom.id,
        endX: ally.mapX + 300,
        endY: ally.mapY,
        targetMarchId: allyMarch.marchId,
        commanderId,
        troops: { [troopId]: 10 },
      }),
    ).rejects.toThrow("INVALID_TARGET");
  });

  it("still attacks a kingdom outside the alliance", async () => {
    const kingdom = await createKingdom();
    const ally = await createKingdom();
    const stranger = await createKingdom();
    await allyKingdoms(kingdom, ally);
    const commanderId = await armKingdom(kingdom.id, 100);

    const res = await svc.sendMarch({
      kingdomId: kingdom.id,
      endX: stranger.mapX,
      endY: stranger.mapY,
      targetKingdomId: stranger.id,
      commanderId,
      troops: { [troopId]: 10 },
    });
    cancelMarchSchedule(res.marchId);

    expect(res.marchId).toBeTruthy();
  });
});
