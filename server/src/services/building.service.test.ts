import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildings, kingdoms } from "../db/schema.js";
import { cancelBuildingSchedule } from "../schedulers/building.scheduler.js";
import { createKingdom, testDb } from "../test/db.js";
import { BuildingService } from "./building.service.js";

const svc = new BuildingService(testDb);
const RICH = {
  food: 1000000,
  wood: 1000000,
  stone: 1000000,
  gold: 1000000,
  iron: 1000000,
};

async function kingdomWithCastle() {
  const k = await createKingdom(undefined, RICH);
  await testDb.insert(buildings).values({
    kingdomId: k.id,
    type: "castle",
    level: 1,
    x: 0,
    z: 0,
    rotation: 0,
  });
  return k;
}

async function warmPool() {
  await Promise.all(
    Array.from({ length: 8 }, () => testDb.execute(sql`select 1`)),
  );
}

function fulfilled<T>(results: PromiseSettledResult<T>[]): T[] {
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

async function countOf(kingdomId: string, type: string) {
  const rows = await testDb
    .select({ id: buildings.id })
    .from(buildings)
    .where(
      and(eq(buildings.kingdomId, kingdomId), eq(buildings.type, type as any)),
    );
  return rows.length;
}

describe("BuildingService under parallel requests", () => {
  it("holds the building cap", async () => {
    const k = await kingdomWithCastle();
    await warmPool();

    const spots = [-20, -10, 10, 20];
    const results = await Promise.allSettled(
      spots.map((x) => svc.placeBuilding(k.id, "barracks", x, 20, 0)),
    );
    for (const r of fulfilled(results)) cancelBuildingSchedule(r.building!.id);

    expect(fulfilled(results)).toHaveLength(1);
    expect(await countOf(k.id, "barracks")).toBe(1);
  });

  it("refuses overlapping placements", async () => {
    const k = await kingdomWithCastle();
    await warmPool();

    const results = await Promise.allSettled([
      svc.placeBuilding(k.id, "barracks", 15, 15, 0),
      svc.placeBuilding(k.id, "storehouse", 15, 15, 0),
      svc.placeBuilding(k.id, "farm", 15, 15, 0),
    ]);
    for (const r of fulfilled(results)) cancelBuildingSchedule(r.building!.id);

    expect(fulfilled(results)).toHaveLength(1);
  });

  it("starts one upgrade and charges for one", async () => {
    const k = await kingdomWithCastle();
    const [farm] = await testDb
      .insert(buildings)
      .values({ kingdomId: k.id, type: "farm", level: 1, x: 15, z: 15 })
      .returning();
    await warmPool();

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => svc.startUpgrade(k.id, farm!.id)),
    );
    cancelBuildingSchedule(farm!.id);

    const started = fulfilled(results);
    expect(started).toHaveLength(1);
    const [after] = await testDb
      .select()
      .from(kingdoms)
      .where(eq(kingdoms.id, k.id));
    expect(after!.food).toBe(RICH.food - started[0]!.cost.food);
  });
});

describe("decorations", () => {
  async function placedPath(kingdomId: string, x: number, z: number) {
    const placed = await svc.placeBuilding(kingdomId, "path", x, z, 0);
    cancelBuildingSchedule(placed.building!.id);
    return placed.building!;
  }

  it("move to a free spot and keep their rotation", async () => {
    const k = await kingdomWithCastle();
    const path = await placedPath(k.id, 10, 10);

    const moved = await svc.moveBuilding(k.id, path.id, 14, 10, 1);

    expect(moved.building).toMatchObject({ id: path.id, x: 14, z: 10, rotation: 1 });
  });

  it("cannot be moved onto another building", async () => {
    const k = await kingdomWithCastle();
    const path = await placedPath(k.id, 10, 10);

    await expect(svc.moveBuilding(k.id, path.id, 0, 0, 0)).rejects.toThrow(
      "OVERLAPS_EXISTING",
    );
  });

  it("are the only buildings that demolish; any building moves", async () => {
    const k = await kingdomWithCastle();
    const [castle] = await testDb
      .select()
      .from(buildings)
      .where(and(eq(buildings.kingdomId, k.id), eq(buildings.type, "castle")));

    const moved = await svc.moveBuilding(k.id, castle!.id, 10, 10, 0);
    expect(moved.building).toMatchObject({ id: castle!.id, x: 10, z: 10 });
    await expect(svc.demolishBuilding(k.id, castle!.id)).rejects.toThrow(
      "CANNOT_DEMOLISH",
    );
  });

  it("demolish and free their spot", async () => {
    const k = await kingdomWithCastle();
    const path = await placedPath(k.id, 10, 10);

    const removed = await svc.demolishBuilding(k.id, path.id);

    expect(removed.buildingId).toBe(path.id);
    expect(await countOf(k.id, "path")).toBe(0);
    const again = await placedPath(k.id, 10, 10);
    expect(again.type).toBe("path");
  });
});
