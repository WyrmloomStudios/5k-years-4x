import { eq } from "drizzle-orm";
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
vi.mock("../schedulers/alliance-building.scheduler.js", () => ({
  scheduleAllianceBuildingCompletion: vi.fn(),
  cancelAllianceBuildingSchedule: vi.fn(),
  rescheduleAllPendingAllianceBuildings: vi.fn(),
  startAllianceBuildingReconciliation: vi.fn(),
}));

import {
  allianceBuildings,
  allianceMembers,
  commanders,
  kingdomCommanders,
  kingdomTroops,
  marches,
  marchTroops,
  troops,
  troopStats,
} from "../db/schema.js";
import {
  ALLIANCE_BUILDING_CONFIG,
  buildRatePerSecond,
} from "../config/alliance-building.config.js";
import { allyKingdoms, createKingdom, testDb } from "../test/db.js";
import { handleMarchArrival } from "../jobs/march.job.js";
import { scheduleAllianceBuildingCompletion } from "../schedulers/alliance-building.scheduler.js";
import { AllianceBuildingService } from "./alliance-building.service.js";
import { projectWorkDone } from "./alliance-building-progress.js";
import { AllianceService } from "./alliance.service.js";
import { MarchService } from "./march.service.js";

const service = new AllianceBuildingService(testDb);
const marchService = new MarchService(testDb);
const allianceService = new AllianceService(testDb);
const BUILD_SECONDS = ALLIANCE_BUILDING_CONFIG.FLAG_BUILD_SECONDS;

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
      name: "Flag Test Infantry",
      faction: "human",
      type: "infantry",
      tier: 3_000_000 + Math.floor(Math.random() * 1_000_000),
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

function farPosition(): { x: number; y: number } {
  return {
    x: 200_000 + Math.floor(Math.random() * 1_000_000),
    y: 200_000 + Math.floor(Math.random() * 1_000_000),
  };
}

async function setRank(playerId: string, rank: "r1" | "r4" | "leader") {
  await testDb
    .update(allianceMembers)
    .set({ rank })
    .where(eq(allianceMembers.playerId, playerId));
}

async function foundedAlliance() {
  const leader = await createKingdom(undefined, spotAsMap(farPosition()));
  const builder = await createKingdom(undefined, spotAsMap(farPosition()));
  const allianceId = await allyKingdoms(leader, builder);
  await setRank(leader.playerId, "leader");
  await setRank(builder.playerId, "r4");
  return { leader, builder, allianceId };
}

async function createBuildMarch(
  kingdomId: string,
  troopCount: number,
  buildingId: string,
  position: { x: number; y: number },
) {
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "build",
      status: "marching",
      targetAllianceBuildingId: buildingId,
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

async function buildingRow(buildingId: string) {
  const [row] = await testDb
    .select()
    .from(allianceBuildings)
    .where(eq(allianceBuildings.id, buildingId));
  return row ?? null;
}

async function rewindAccrual(buildingId: string, seconds: number) {
  const row = await buildingRow(buildingId);
  await testDb
    .update(allianceBuildings)
    .set({
      workAccruedAt: new Date(row!.workAccruedAt.getTime() - seconds * 1000),
    })
    .where(eq(allianceBuildings.id, buildingId));
}

async function armKingdom(kingdomId: string, count: number) {
  await testDb.insert(kingdomTroops).values({ kingdomId, troopId, count });
  const [commander] = await testDb
    .insert(commanders)
    .values({
      name: `Flag Test Cmdr ${++fixtureSeq}_${Date.now()}`,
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
  await testDb.insert(kingdomCommanders).values({
    kingdomId,
    commanderId: commander!.id,
    marchIconKey: "x",
  });
  return commander!.id;
}

describe("placing an alliance flag", () => {
  it("needs membership and a rank that may build", async () => {
    const outsider = await createKingdom(undefined, spotAsMap(farPosition()));
    const spot = farPosition();
    await expect(
      service.place({
        playerId: outsider.playerId,
        type: "flag",
        ...spotAsMap(spot),
      }),
    ).rejects.toThrow("NOT_IN_ALLIANCE");

    const { leader, builder } = await foundedAlliance();
    await setRank(builder.playerId, "r1");
    await expect(
      service.place({
        playerId: builder.playerId,
        type: "flag",
        ...spotAsMap(spot),
      }),
    ).rejects.toThrow("INSUFFICIENT_RANK");

    await setRank(builder.playerId, "r4");
    const before = Date.now();
    const placed = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    expect(placed.status).toBe("constructing");
    expect(placed.workRequired).toBe(BUILD_SECONDS);
    expect(placed.workDone).toBe(0);
    expect(placed.ratePerSecond).toBe(1);
    expect(placed.garrisonTroops).toBe(0);
    const completesAt = new Date(placed.completesAt!).getTime();
    expect(completesAt).toBeGreaterThanOrEqual(before + BUILD_SECONDS * 1000);
    expect(completesAt).toBeLessThan(before + BUILD_SECONDS * 1000 + 5_000);
    expect(scheduleAllianceBuildingCompletion).toHaveBeenCalledWith(
      placed.id,
      expect.any(Date),
    );
    expect(placed.allianceTag).toBeTruthy();
    void leader;
  });

  it("keeps clear of kingdoms and other flags", async () => {
    const { builder } = await foundedAlliance();
    await expect(
      service.place({
        playerId: builder.playerId,
        type: "flag",
        mapX: builder.mapX + 1,
        mapY: builder.mapY,
      }),
    ).rejects.toThrow("TOO_CLOSE");

    const spot = farPosition();
    await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    await expect(
      service.place({
        playerId: builder.playerId,
        type: "flag",
        mapX: spot.x + 2,
        mapY: spot.y,
      }),
    ).rejects.toThrow("TOO_CLOSE");

    await expect(
      service.place({
        playerId: builder.playerId,
        type: "flag",
        mapX: spot.x + ALLIANCE_BUILDING_CONFIG.FLAG_MIN_SPACING + 1,
        mapY: spot.y,
      }),
    ).rejects.toThrow("INSIDE_TERRITORY");

    const outside = await service.place({
      playerId: builder.playerId,
      type: "flag",
      mapX: spot.x + ALLIANCE_BUILDING_CONFIG.FLAG_TERRITORY_RADIUS + 1,
      mapY: spot.y,
    });
    expect(outside.status).toBe("constructing");
  });
});

describe("territory connection", () => {
  it("a later flag must touch an existing built flag's territory", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const first = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    await testDb
      .update(allianceBuildings)
      .set({ status: "built", completesAt: null, completedAt: new Date() })
      .where(eq(allianceBuildings.id, first.id));

    const reach = ALLIANCE_BUILDING_CONFIG.FLAG_TERRITORY_RADIUS * 2;
    await expect(
      service.place({
        playerId: builder.playerId,
        type: "flag",
        mapX: spot.x + reach + 1,
        mapY: spot.y,
      }),
    ).rejects.toThrow("NOT_CONNECTED");

    const touching = await service.place({
      playerId: builder.playerId,
      type: "flag",
      mapX: spot.x + reach,
      mapY: spot.y,
    });
    expect(touching.status).toBe("constructing");
  });
});

describe("listing", () => {
  it("lists only the player's own alliance buildings", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const mine = await service.listForPlayer(builder.playerId);
    expect(mine.map((building) => building.id)).toEqual([flag.id]);

    const { builder: outsider } = await foundedAlliance();
    expect(await service.listForPlayer(outsider.playerId)).toEqual([]);
  });
});

describe("demolishing", () => {
  it("only the owning alliance's builders may demolish, and the garrison goes home", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 300, flag.id, spot);
    await handleMarchArrival(march.id);

    const { builder: outsider } = await foundedAlliance();
    await expect(
      service.demolish({ playerId: outsider.playerId, buildingId: flag.id }),
    ).rejects.toThrow("NOT_YOUR_BUILDING");

    await service.demolish({ playerId: builder.playerId, buildingId: flag.id });

    expect(await buildingRow(flag.id)).toBeNull();
    const recalled = await marchRow(march.id);
    expect(recalled.status).toBe("returning");
    expect(recalled.targetAllianceBuildingId).toBeNull();
  });
});

describe("sending a march to a flag", () => {
  it("only allies may march to the building", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });

    const stranger = await createKingdom(undefined, {
      mapX: spot.x - 50,
      mapY: spot.y,
    });
    const strangerCommander = await armKingdom(stranger.id, 100);
    await expect(
      marchService.sendMarch({
        kingdomId: stranger.id,
        endX: spot.x,
        endY: spot.y,
        targetAllianceBuildingId: flag.id,
        commanderId: strangerCommander,
        troops: { [troopId]: 10 },
      }),
    ).rejects.toThrow("INVALID_TARGET");

    const builderCommander = await armKingdom(builder.id, 100);
    const sent = await marchService.sendMarch({
      kingdomId: builder.id,
      endX: spot.x,
      endY: spot.y,
      targetAllianceBuildingId: flag.id,
      commanderId: builderCommander,
      troops: { [troopId]: 10 },
    });
    const march = await marchRow(sent.marchId);
    expect(march.type).toBe("build");
    expect(march.targetAllianceBuildingId).toBe(flag.id);
    expect(march.endX).toBe(spot.x);
    expect(march.endY).toBe(spot.y);
  });
});

describe("garrisoning and construction", () => {
  it("an arriving ally garrisons and raises the build rate", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 1_000, flag.id, spot);

    await handleMarchArrival(march.id);

    expect((await marchRow(march.id)).status).toBe("garrisoned");
    const row = (await buildingRow(flag.id))!;
    expect(row.garrisonTroops).toBe(1_000);
    expect(row.garrisonMarches).toBe(1);
    expect(row.status).toBe("constructing");
    const rate = buildRatePerSecond(1_000);
    const expectedCompletion =
      row.workAccruedAt.getTime() +
      ((BUILD_SECONDS - row.workDone) / rate) * 1000;
    expect(
      Math.abs(row.completesAt!.getTime() - expectedCompletion),
    ).toBeLessThan(1_500);
    expect(row.completesAt!.getTime()).toBeLessThan(
      Date.now() + (BUILD_SECONDS / rate) * 1000 + 5_000,
    );
  });

  it("folds work at the garrison rate and finishes with the garrison in place", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 1_000, flag.id, spot);
    await handleMarchArrival(march.id);
    const rate = buildRatePerSecond(1_000);

    const halfway = Math.floor(BUILD_SECONDS / rate / 2);
    await rewindAccrual(flag.id, halfway);
    const partial = (await service.sync(flag.id))!;
    expect(partial.status).toBe("constructing");
    expect(Math.abs(partial.workDone - halfway * rate)).toBeLessThan(rate * 3);
    expect(
      projectWorkDone((await buildingRow(flag.id))!, Date.now() + 10_000),
    ).toBeGreaterThan(partial.workDone);

    await rewindAccrual(flag.id, BUILD_SECONDS);
    const done = (await service.sync(flag.id))!;
    expect(done.status).toBe("built");
    expect(done.workDone).toBe(BUILD_SECONDS);
    expect(done.completesAt).toBeNull();
    expect(done.completedAt).not.toBeNull();
    expect((await marchRow(march.id)).status).toBe("garrisoned");
    expect(done.garrisonTroops).toBe(1_000);
  });

  it("recalling a garrisoned march drops it from the garrison", async () => {
    const { builder } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 500, flag.id, spot);
    await handleMarchArrival(march.id);

    await marchService.recallMarch({
      kingdomId: builder.id,
      marchId: march.id,
      playerId: builder.playerId,
    });

    const recalled = await marchRow(march.id);
    expect(recalled.status).toBe("returning");
    expect(recalled.targetAllianceBuildingId).toBeNull();
    const row = (await buildingRow(flag.id))!;
    expect(row.garrisonTroops).toBe(0);
    expect(row.garrisonMarches).toBe(0);
    expect(row.status).toBe("constructing");
  });

  it("a kingdom that left the alliance holds outside instead of garrisoning", async () => {
    const { builder, leader } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: leader.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 500, flag.id, spot);
    await testDb
      .delete(allianceMembers)
      .where(eq(allianceMembers.playerId, builder.playerId));

    await handleMarchArrival(march.id);

    const held = await marchRow(march.id);
    expect(held.status).toBe("holding");
    expect(held.targetAllianceBuildingId).toBeNull();
    expect((await buildingRow(flag.id))!.garrisonTroops).toBe(0);
  });

  it("leaving the alliance evicts a garrisoned march", async () => {
    const { builder, leader } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: leader.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const march = await createBuildMarch(builder.id, 500, flag.id, spot);
    await handleMarchArrival(march.id);
    expect((await buildingRow(flag.id))!.garrisonTroops).toBe(500);

    await allianceService.leaveAlliance({ playerId: builder.playerId });

    expect((await marchRow(march.id)).status).toBe("returning");
    expect((await buildingRow(flag.id))!.garrisonTroops).toBe(0);
  });

  it("disbanding the alliance removes its flags and sends builders home", async () => {
    const { builder, leader } = await foundedAlliance();
    const spot = farPosition();
    const flag = await service.place({
      playerId: builder.playerId,
      type: "flag",
      ...spotAsMap(spot),
    });
    const garrisoned = await createBuildMarch(builder.id, 500, flag.id, spot);
    await handleMarchArrival(garrisoned.id);
    const incoming = await createBuildMarch(leader.id, 200, flag.id, {
      x: spot.x + 1,
      y: spot.y,
    });

    await allianceService.disbandAlliance({ actorPlayerId: leader.playerId });

    expect(await buildingRow(flag.id)).toBeNull();
    expect((await marchRow(garrisoned.id)).status).toBe("returning");
    expect((await marchRow(incoming.id)).status).toBe("returning");
  });
});

function spotAsMap(spot: { x: number; y: number }) {
  return { mapX: spot.x, mapY: spot.y };
}
