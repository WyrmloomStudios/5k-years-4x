import { describe, expect, it } from "vitest";
import {
  BUILDING_DEFINITIONS,
  CONSTRUCT_CONFIG,
  DECORATION_MAX_LEVEL,
  MAX_BUILDING_COUNT,
  MAX_BUILDING_LEVEL,
  UPGRADE_CONFIG,
  isDecoration,
  maxLevelOf,
} from "./building.config.js";

describe("decorations", () => {
  const decorations = Object.keys(BUILDING_DEFINITIONS).filter(isDecoration);

  it("include the path", () => {
    expect(decorations).toContain("path");
  });

  it("cap at level one with no upgrade ladder", () => {
    for (const type of decorations) {
      expect(maxLevelOf(type)).toBe(DECORATION_MAX_LEVEL);
      expect(UPGRADE_CONFIG[type]).toBeUndefined();
    }
  });

  it("have no count cap and a construct cost", () => {
    for (const type of decorations) {
      expect(MAX_BUILDING_COUNT[type]).toBeUndefined();
      expect(CONSTRUCT_CONFIG[type]).toBeDefined();
    }
  });

  it("leave real buildings on the full ladder", () => {
    expect(maxLevelOf("farm")).toBe(MAX_BUILDING_LEVEL);
  });
});
