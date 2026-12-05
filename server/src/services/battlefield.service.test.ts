import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { testDb } from "../test/db.js";
import { battlefields, players } from "../db/schema.js";
import {
  BATTLEFIELD_CONFIG,
  battlefieldDecayFactor,
} from "../config/battlefield.config.js";
import {
  BattlefieldService,
  cellOf,
  recordCasualties,
} from "./battlefield.service.js";
import { runDevCommand } from "./dev-command.service.js";
import { createKingdom } from "../test/db.js";
import { troops, troopStats } from "../db/schema.js";
import { resetTroopCatalog } from "../db/troop-catalog.js";

const service = new BattlefieldService(testDb);

function farCell(): { x: number; y: number } {
  return {
    x:
      200_000 +
      Math.floor(Math.random() * 1_000_000) * BATTLEFIELD_CONFIG.CELL_SIZE,
    y:
      200_000 +
      Math.floor(Math.random() * 1_000_000) * BATTLEFIELD_CONFIG.CELL_SIZE,
  };
}

async function rowFor(x: number, y: number) {
  const { cellX, cellY } = cellOf(x, y);
  const [row] = await testDb
    .select()
    .from(battlefields)
    .where(and(eq(battlefields.cellX, cellX), eq(battlefields.cellY, cellY)));
  return row;
}

describe("battlefield cells", () => {
  it("accumulates casualties into the cell under the army and flushes them with a troop mix", async () => {
    const spot = farCell();
    recordCasualties(spot.x + 1.5, spot.y + 2.5, 120, [
      { type: "infantry", faction: "orc", tier: 1, count: 90 },
      { type: "archer", faction: "orc", tier: 1, count: 30 },
    ]);
    recordCasualties(spot.x + 0.5, spot.y + 0.5, 30, [
      { type: "infantry", faction: "orc", tier: 1, count: 30 },
    ]);

    const changed = await service.flush();
    const cell = changed.find(
      (entry) =>
        entry.cellX === cellOf(spot.x, spot.y).cellX &&
        entry.cellY === cellOf(spot.x, spot.y).cellY,
    );
    expect(cell).toBeDefined();
    expect(cell!.casualties).toBe(150);
    const infantry = cell!.mix.find((entry) => entry.type === "infantry");
    expect(infantry?.count).toBe(120);

    const row = await rowFor(spot.x, spot.y);
    expect(row).toBeDefined();
    expect(row!.casualties).toBe(150);
  });

  it("decays stored casualties by half-life before adding new ones", async () => {
    const spot = farCell();
    const earlier = new Date(
      Date.now() - BATTLEFIELD_CONFIG.HALF_LIFE_HOURS * 3600 * 1000,
    );
    recordCasualties(spot.x, spot.y, 1000, []);
    await service.flush(earlier);

    recordCasualties(spot.x, spot.y, 100, []);
    const now = new Date();
    await service.flush(now);

    const row = await rowFor(spot.x, spot.y);
    expect(row!.casualties).toBeCloseTo(600, 0);
  });

  it("projects decay on read and drops cells under the floor", async () => {
    const spot = farCell();
    recordCasualties(spot.x, spot.y, 400, []);
    const twoHalfLivesAgo = new Date(
      Date.now() - 2 * BATTLEFIELD_CONFIG.HALF_LIFE_HOURS * 3600 * 1000,
    );
    await service.flush(twoHalfLivesAgo);

    const bounds = {
      minX: spot.x - 10,
      minY: spot.y - 10,
      maxX: spot.x + 10,
      maxY: spot.y + 10,
    };
    const cells = await service.getInBounds(bounds);
    const cell = cells.find(
      (entry) => entry.cellX === cellOf(spot.x, spot.y).cellX,
    );
    expect(cell).toBeDefined();
    expect(cell!.casualties).toBeCloseTo(100, 0);

    const tiny = farCell();
    recordCasualties(tiny.x, tiny.y, 8, []);
    await service.flush(twoHalfLivesAgo);
    const tinyCells = await service.getInBounds({
      minX: tiny.x - 1,
      minY: tiny.y - 1,
      maxX: tiny.x + 1,
      maxY: tiny.y + 1,
    });
    expect(
      tinyCells.find((entry) => entry.cellX === cellOf(tiny.x, tiny.y).cellX),
    ).toBeUndefined();

    await service.decaySweep();
    expect(await rowFor(tiny.x, tiny.y)).toBeUndefined();
    expect(await rowFor(spot.x, spot.y)).toBeDefined();
  });

  it("decay factor halves per half-life", () => {
    const halfLifeMs = BATTLEFIELD_CONFIG.HALF_LIFE_HOURS * 3600 * 1000;
    expect(battlefieldDecayFactor(0)).toBe(1);
    expect(battlefieldDecayFactor(halfLifeMs)).toBeCloseTo(0.5, 6);
    expect(battlefieldDecayFactor(3 * halfLifeMs)).toBeCloseTo(0.125, 6);
  });
});

describe("/simdeaths", () => {
  it("paints casualties around the viewport centre through the real pipeline", async () => {
    const kingdom = await createKingdom();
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
    await testDb
      .insert(troops)
      .values({
        name: "Sim Infantry",
        faction: "orc",
        type: "infantry",
        tier: 31,
        troopStatsId: stats!.id,
      })
      .onConflictDoNothing();
    resetTroopCatalog();
    await testDb
      .update(players)
      .set({ role: "gamemaster" })
      .where(eq(players.id, kingdom.playerId!));
    const spot = farCell();
    const result = await runDevCommand(
      {
        db: testDb,
        items: null as never,
        kingdomId: kingdom.id,
        actor: { playerId: kingdom.playerId!, ipAddress: "127.0.0.1" },
        battlefields: service,
        viewport: {
          minX: spot.x - 20,
          minY: spot.y - 20,
          maxX: spot.x + 20,
          maxY: spot.y + 20,
        },
      },
      "/simdeaths 500k 6",
    );
    expect(result.message).toContain("Simulated 500,000 deaths");
    const cells = await service.getInBounds({
      minX: spot.x - 12,
      minY: spot.y - 12,
      maxX: spot.x + 12,
      maxY: spot.y + 12,
    });
    const total = cells.reduce((sum, cell) => sum + cell.casualties, 0);
    expect(total).toBeGreaterThan(499_000);
    expect(cells.length).toBeGreaterThan(1);
    expect(cells[0]!.mix.length).toBeGreaterThan(0);
  });
});
