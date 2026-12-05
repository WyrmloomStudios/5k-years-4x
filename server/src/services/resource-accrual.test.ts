import { describe, expect, it } from "vitest";
import { createKingdom, testDb } from "../test/db.js";
import {
  accrueKingdomResources,
  accrueManyKingdomResources,
} from "./resource-accrual.js";

const HOUR_MS = 60 * 60 * 1000;

describe("accrueKingdomResources", () => {
  it("credits rate × elapsed time since the last accrual", async () => {
    const kingdom = await createKingdom(undefined, {
      food: 1_000,
      wood: 0,
      foodPerHour: 3_600,
      woodPerHour: 100,
      resourcesLastCalculatedAt: new Date(Date.now() - HOUR_MS),
    });

    const accrued = await accrueKingdomResources(testDb, kingdom.id);

    expect(accrued).not.toBeNull();
    expect(accrued!.food).toBeGreaterThanOrEqual(1_000 + 3_500);
    expect(accrued!.food).toBeLessThan(1_000 + 3_700);
    expect(accrued!.wood).toBeGreaterThanOrEqual(97);
    expect(accrued!.wood).toBeLessThan(103);
    expect(accrued!.resourcesLastCalculatedAt.getTime()).toBeGreaterThan(
      kingdom.resourcesLastCalculatedAt.getTime(),
    );
  });

  it("leaves a freshly-accrued kingdom untouched (60s guard)", async () => {
    const kingdom = await createKingdom(undefined, {
      food: 1_000,
      foodPerHour: 3_600,
      resourcesLastCalculatedAt: new Date(),
    });

    const accrued = await accrueKingdomResources(testDb, kingdom.id);

    expect(accrued).not.toBeNull();
    expect(accrued!.food).toBe(1_000);
  });

  it("returns null for an unknown kingdom", async () => {
    const accrued = await accrueKingdomResources(
      testDb,
      "00000000-0000-0000-0000-000000000000",
    );
    expect(accrued).toBeNull();
  });
});

describe("accrueManyKingdomResources", () => {
  it("updates only stale kingdoms and returns exactly those rows", async () => {
    const staleKingdom = await createKingdom(undefined, {
      food: 0,
      foodPerHour: 3_600,
      resourcesLastCalculatedAt: new Date(Date.now() - HOUR_MS),
    });
    const freshKingdom = await createKingdom(undefined, {
      food: 0,
      foodPerHour: 3_600,
      resourcesLastCalculatedAt: new Date(),
    });

    const updated = await accrueManyKingdomResources(testDb, [
      staleKingdom.id,
      freshKingdom.id,
    ]);

    expect(updated.map((row) => row.id)).toEqual([staleKingdom.id]);
    expect(updated[0]!.food).toBeGreaterThanOrEqual(3_500);
  });

  it("no-ops on an empty id list", async () => {
    expect(await accrueManyKingdomResources(testDb, [])).toEqual([]);
  });
});
