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

import { createKingdom, testDb } from "../test/db.js";
import { marches, marchTroops, troops, troopStats } from "../db/schema.js";
import { resetTroopCatalog } from "../db/troop-catalog.js";
import { roomRegistry } from "../registry/room.registry.js";
import { MarchService } from "./march.service.js";
import {
  effectiveFormation,
  formationDamageTakenMultiplier,
  formationSupported,
} from "./formation-state.js";
import { FORMATIONS } from "../config/formation.config.js";
import {
  engageMarchWithMarch,
  getBattleState,
  runBattleTick,
} from "./battle.service.js";

const FORMATION_TEST_TIER = 41;
const service = new MarchService(testDb);
let spearTroopId: string;
let archerTroopId: string;

async function troopOfType(type: "spearmen" | "archer"): Promise<string> {
  const [existing] = await testDb
    .select({ id: troops.id })
    .from(troops)
    .where(
      and(
        eq(troops.faction, "orc"),
        eq(troops.type, type),
        eq(troops.tier, FORMATION_TEST_TIER),
      ),
    )
    .limit(1);
  if (existing) return existing.id;
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 1,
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
      name: `Formation ${type}`,
      faction: "orc",
      type,
      tier: FORMATION_TEST_TIER,
      troopStatsId: stats!.id,
    })
    .returning();
  return troop!.id;
}

beforeAll(async () => {
  spearTroopId = await troopOfType("spearmen");
  archerTroopId = await troopOfType("archer");
  resetTroopCatalog();
});

async function holdingMarch(
  kingdomId: string,
  troopId: string,
  status: "holding" | "marching" = "holding",
) {
  const now = new Date();
  const spot = {
    x: 300_000 + Math.floor(Math.random() * 1_000_000),
    y: 300_000 + Math.floor(Math.random() * 1_000_000),
  };
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "attack",
      status,
      startX: spot.x,
      startY: spot.y,
      endX: status === "holding" ? spot.x : spot.x + 30,
      endY: spot.y,
      speedUnitsPerSecond: 1,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: status === "holding" ? now : new Date(now.getTime() + 30_000),
    })
    .returning();
  await testDb
    .insert(marchTroops)
    .values({ marchId: march!.id, troopId, count: 200, woundedCount: 0 });
  return march!;
}

async function formationOf(marchId: string): Promise<string> {
  const [row] = await testDb
    .select({ formation: marches.formation })
    .from(marches)
    .where(eq(marches.id, marchId));
  return row!.formation;
}

describe("march formations", () => {
  it("a holding spearmen march braces into a spear wall and breaks out of it", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, spearTroopId);
    const pushed = vi.spyOn(roomRegistry, "broadcastMarchFormationChanged");

    const result = await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });
    expect(result.formation).toBe("spear_wall");
    expect(await formationOf(march.id)).toBe("spear_wall");
    expect(pushed).toHaveBeenCalledWith(
      march.id,
      expect.objectContaining({
        formation: "spear_wall",
        formationPhase: "forming",
      }),
    );

    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "none",
    });
    expect(await formationOf(march.id)).toBe("none");
  });

  it("refuses a spear wall for a march without spearmen", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, archerTroopId);
    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId!,
        formation: "spear_wall",
      }),
    ).rejects.toThrow("FORMATION_NOT_AVAILABLE");
  });

  it("refuses a moving march, an unknown formation, and another player's march", async () => {
    const kingdom = await createKingdom();
    const moving = await holdingMarch(kingdom.id, spearTroopId, "marching");
    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: moving.id,
        playerId: kingdom.playerId!,
        formation: "spear_wall",
      }),
    ).rejects.toThrow("INVALID_STATUS");

    const holding = await holdingMarch(kingdom.id, spearTroopId);
    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: holding.id,
        playerId: kingdom.playerId!,
        formation: "turtle",
      }),
    ).rejects.toThrow("UNKNOWN_FORMATION");

    const stranger = await createKingdom();
    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: holding.id,
        playerId: stranger.playerId!,
        formation: "spear_wall",
      }),
    ).rejects.toThrow("NOT_OWNER");
  });

  it("moving the march breaks the formation", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, spearTroopId);
    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });

    await service.moveMarch({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      endX: march.endX + 10,
      endY: march.endY,
    });
    expect(await formationOf(march.id)).toBe("none");
  });

  it("losing every spearman breaks the wall on its own", async () => {
    const kingdom = await createKingdom();
    const wall = await holdingMarch(kingdom.id, spearTroopId);
    await testDb
      .update(marchTroops)
      .set({ count: 3 })
      .where(eq(marchTroops.marchId, wall.id));
    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: wall.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });

    const enemy = await createKingdom();
    const [attacker] = await testDb
      .insert(marches)
      .values({
        attackerKingdomId: enemy.id,
        type: "attack",
        status: "holding",
        startX: wall.endX + 2,
        startY: wall.endY,
        endX: wall.endX + 2,
        endY: wall.endY,
        speedUnitsPerSecond: 1,
        standoffRadius: 1,
        departedAt: new Date(),
        arrivesAt: new Date(),
      })
      .returning();
    await testDb
      .insert(marchTroops)
      .values({
        marchId: attacker!.id,
        troopId: spearTroopId,
        count: 5000,
        woundedCount: 0,
      });

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: attacker!.id,
      defenderMarchId: wall.id,
    }))!;
    for (let tick = 0; tick < 40 && getBattleState(battleId); tick++)
      await runBattleTick(battleId);

    expect(await formationOf(wall.id)).toBe("none");
  });

  it("being attacked while forming interrupts the formation", async () => {
    const kingdom = await createKingdom();
    const forming = await holdingMarch(kingdom.id, spearTroopId);
    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: forming.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });

    const enemy = await createKingdom();
    const [attacker] = await testDb
      .insert(marches)
      .values({
        attackerKingdomId: enemy.id,
        type: "attack",
        status: "holding",
        startX: forming.endX + 2,
        startY: forming.endY,
        endX: forming.endX + 2,
        endY: forming.endY,
        speedUnitsPerSecond: 1,
        standoffRadius: 1,
        departedAt: new Date(),
        arrivesAt: new Date(),
      })
      .returning();
    await testDb
      .insert(marchTroops)
      .values({
        marchId: attacker!.id,
        troopId: spearTroopId,
        count: 200,
        woundedCount: 0,
      });
    const pushed = vi.spyOn(roomRegistry, "broadcastMarchFormationChanged");

    const battleId = (await engageMarchWithMarch({
      attackerMarchId: attacker!.id,
      defenderMarchId: forming.id,
    }))!;
    for (
      let tick = 0;
      tick < 40 && (await formationOf(forming.id)) !== "none";
      tick++
    )
      await runBattleTick(battleId);

    const state = getBattleState(battleId);
    expect(state).toBeDefined();
    expect(await formationOf(forming.id)).toBe("none");
    expect(pushed).toHaveBeenCalledWith(
      forming.id,
      expect.objectContaining({ formation: "none", formationPhase: "none" }),
    );
    const interrupted = state!.armies.some((army) =>
      state!.chronicle
        .entriesFor(army.id)
        .some(
          (entry) =>
            entry.kind === "formation" && entry.change === "interrupted",
        ),
    );
    expect(interrupted).toBe(true);
  });

  it("forming takes time, refuses a second order, and becomes formed when its time passes", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, spearTroopId);
    const result = await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });
    expect(result.formationPhase).toBe("forming");
    const endsAt = new Date(result.formationPhaseEndsAt).getTime();
    expect(endsAt - Date.now()).toBeGreaterThan(7_000);

    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId!,
        formation: "spear_wall",
      }),
    ).rejects.toThrow("FORMATION_BUSY");

    const [row] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, march.id));
    expect(effectiveFormation(row!, Date.now()).phase).toBe("forming");
    expect(effectiveFormation(row!, endsAt + 1).phase).toBe("formed");
  });

  it("a formed wall must unform before it moves: the march departs when unforming ends", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, spearTroopId);
    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });
    await testDb
      .update(marches)
      .set({ formationPhaseEndsAt: new Date(Date.now() - 1000) })
      .where(eq(marches.id, march.id));

    const before = Date.now();
    await service.moveMarch({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      endX: march.endX + 10,
      endY: march.endY,
    });
    const [row] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, march.id));
    expect(row!.formationPhase).toBe("unforming");
    const wait = row!.departedAt.getTime() - before;
    expect(wait).toBeGreaterThan(5_500);
    expect(wait).toBeLessThan(6_500);
    expect(row!.formationPhaseEndsAt!.getTime()).toBe(
      row!.departedAt.getTime(),
    );
    expect(row!.arrivesAt.getTime()).toBeGreaterThan(row!.departedAt.getTime());
  });

  it("breaking a formed wall takes the unform time; cancelling a fresh order is free", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, spearTroopId);
    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });
    const cancelled = await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "none",
    });
    expect(cancelled.formationPhase).toBe("none");

    await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "spear_wall",
    });
    await testDb
      .update(marches)
      .set({ formationPhaseEndsAt: new Date(Date.now() - 1000) })
      .where(eq(marches.id, march.id));
    const breaking = await service.setMarchFormation({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId!,
      formation: "none",
    });
    expect(breaking.formationPhase).toBe("unforming");
    expect(
      new Date(breaking.formationPhaseEndsAt).getTime() - Date.now(),
    ).toBeGreaterThan(5_000);
  });
});

describe("spear wall flanks", () => {
  const formed = {
    key: "spear_wall" as const,
    phase: "formed" as const,
    endsAt: null,
  };
  const origin = { x: 0, y: 0 };

  it("takes less from the front, far less from cavalry in front, and more from behind", () => {
    expect(
      formationDamageTakenMultiplier(formed, 0, origin, { x: 5, y: 0 }, 0),
    ).toBeCloseTo(0.7, 6);
    expect(
      formationDamageTakenMultiplier(formed, 0, origin, { x: 5, y: 0 }, 1),
    ).toBeCloseTo(0.45, 6);
    expect(
      formationDamageTakenMultiplier(formed, 0, origin, { x: -5, y: 0 }, 1),
    ).toBeCloseTo(FORMATIONS.spear_wall.rearDamageTaken, 6);
    expect(
      formationDamageTakenMultiplier(formed, 0, origin, { x: 0, y: 5 }, 0),
    ).toBe(1);
  });

  it("applies nothing until formed", () => {
    expect(
      formationDamageTakenMultiplier(
        { ...formed, phase: "forming" },
        0,
        origin,
        { x: -5, y: 0 },
        0,
      ),
    ).toBe(1);
  });
});

describe("formation facing", () => {
  it("locks to the last leg walked, not start to end", () => {
    const heading = MarchService.lastHeading({
      startX: 0,
      startY: 0,
      endX: 10,
      endY: 0,
      pathPoints: JSON.stringify([{ x: 20, y: 0 }]),
    });
    expect(heading).toBeCloseTo(Math.PI, 6);
    expect(
      MarchService.lastHeading({
        startX: 5,
        startY: 5,
        endX: 5,
        endY: 5,
        pathPoints: null,
      }),
    ).toBeNull();
  });
});

describe("formation troop share", () => {
  it("needs at least 90% of the healthy army to be spearmen", () => {
    expect(
      formationSupported("spear_wall", [
        { type: "spearmen", count: 900 },
        { type: "archer", count: 100 },
      ]),
    ).toBe(true);
    expect(
      formationSupported("spear_wall", [
        { type: "spearmen", count: 899 },
        { type: "archer", count: 101 },
      ]),
    ).toBe(false);
    expect(
      formationSupported("spear_wall", [
        { type: "spearmen", count: 1 },
        { type: "infantry", count: 5000 },
      ]),
    ).toBe(false);
    expect(
      formationSupported("spear_wall", [{ type: "spearmen", count: 0 }]),
    ).toBe(false);
  });

  it("refuses a wall for a mostly-archer army that carries a few spearmen", async () => {
    const kingdom = await createKingdom();
    const march = await holdingMarch(kingdom.id, archerTroopId);
    await testDb
      .insert(marchTroops)
      .values({
        marchId: march.id,
        troopId: spearTroopId,
        count: 5,
        woundedCount: 0,
      });
    await expect(
      service.setMarchFormation({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId!,
        formation: "spear_wall",
      }),
    ).rejects.toThrow("FORMATION_NOT_AVAILABLE");
  });
});
