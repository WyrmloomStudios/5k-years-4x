import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
import { kingdoms } from "../db/schema.js";
import { DEV_STARTING_RESOURCES } from "../config/kingdom.config.js";
import { createKingdom, testDb, truncateAll } from "../test/db.js";
import { topUpKingdomResources } from "./resource-topup.js";

describe("topUpKingdomResources", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("raises every resource to the dev floor", async () => {
    const kingdom = await createKingdom(undefined, { food: 500, gold: 100 });
    const funded = await topUpKingdomResources(testDb, kingdom.id);
    expect(funded).toMatchObject(DEV_STARTING_RESOURCES);
    const stored = await testDb.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdom.id),
    });
    expect(stored?.wood).toBe(DEV_STARTING_RESOURCES.wood);
  });

  it("never lowers a resource already above the floor", async () => {
    const kingdom = await createKingdom(undefined, {
      food: DEV_STARTING_RESOURCES.food * 3,
      stone: 10,
    });
    const funded = await topUpKingdomResources(testDb, kingdom.id);
    expect(funded?.food).toBe(DEV_STARTING_RESOURCES.food * 3);
    expect(funded?.stone).toBe(DEV_STARTING_RESOURCES.stone);
  });

  it("returns null for an unknown kingdom", async () => {
    expect(
      await topUpKingdomResources(testDb, "00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
  });
});
