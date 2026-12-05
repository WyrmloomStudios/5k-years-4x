import { describe, expect, it } from "vitest";
import { npcLootItemKey } from "./npc.config.js";
import {
  RESOURCE_CHEST_AMOUNTS,
  resourceChestKey,
} from "./resource-chest.config.js";

describe("resource chests", () => {
  it("names one item per size", () => {
    expect(RESOURCE_CHEST_AMOUNTS.map(resourceChestKey)).toEqual([
      "random_resource_chest_1k",
      "random_resource_chest_10k",
      "random_resource_chest_50k",
      "random_resource_chest_100k",
      "random_resource_chest_500k",
      "random_resource_chest_1m",
      "random_resource_chest_5m",
    ]);
  });

  it("drops bigger chests from higher-level npcs", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map(npcLootItemKey)).toEqual([
      "random_resource_chest_1k",
      "random_resource_chest_1k",
      "random_resource_chest_10k",
      "random_resource_chest_10k",
      "random_resource_chest_50k",
      "random_resource_chest_100k",
      "random_resource_chest_100k",
      "random_resource_chest_500k",
      "random_resource_chest_1m",
      "random_resource_chest_5m",
      "random_resource_chest_5m",
    ]);
  });
});
