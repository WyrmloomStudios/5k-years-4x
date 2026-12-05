import { describe, expect, it } from "vitest";
import type { kingdoms } from "../db/schema.js";
import { buildResourceSnapshot } from "./resource-snapshot.js";

const row = {
  id: "k1",
  food: 1,
  wood: 2,
  stone: 3,
  iron: 4,
  gold: 5,
  foodPerHour: 10,
  woodPerHour: 20,
  stonePerHour: 30,
  ironPerHour: 40,
  goldPerHour: 50,
  resourcesLastCalculatedAt: new Date("2030-01-01T00:00:00.000Z"),
} as unknown as typeof kingdoms.$inferSelect;

describe("buildResourceSnapshot", () => {
  it("maps a kingdom row to a resource snapshot", () => {
    expect(buildResourceSnapshot(row)).toEqual({
      kingdomId: "k1",
      food: 1,
      wood: 2,
      stone: 3,
      iron: 4,
      gold: 5,
      foodPerHour: 10,
      woodPerHour: 20,
      stonePerHour: 30,
      ironPerHour: 40,
      goldPerHour: 50,
      serverTime: "2030-01-01T00:00:00.000Z",
    });
  });
});
