import { describe, expect, it } from "vitest";
import { CONSTRUCT_CONFIG } from "./building.config.js";
import {
  BUILDING_CATALOG,
  CITY_BOUNDS,
  GRID_SIZE,
  snapToGrid,
  validatePlacement,
} from "./building-placement.config.js";
import { buildBuildingConfig } from "./building-config.dto.js";

describe("building placement catalog", () => {
  it("has a footprint for every constructible building", () => {
    for (const type of Object.keys(CONSTRUCT_CONFIG)) {
      expect(BUILDING_CATALOG[type], type).toBeDefined();
      expect(validatePlacement([], type, 0, 0, 0)).toBeNull();
    }
  });

  it("publishes footprints and city bounds in the building config", () => {
    const config = buildBuildingConfig();
    expect(config.cityBounds).toEqual(CITY_BOUNDS);
    expect(config.gridSize).toBe(GRID_SIZE);
    for (const building of config.buildings) {
      const footprint = BUILDING_CATALOG[building.type]!;
      expect(building.footprint).toEqual({
        width: footprint.footprintW,
        depth: footprint.footprintD,
        padding: footprint.padding,
      });
    }
  });
});

describe("grid snapping", () => {
  it("puts even footprints on whole metres and odd ones on half metres", () => {
    expect(snapToGrid(BUILDING_CATALOG.farm!, 1.3, 2.7, 0)).toEqual({ x: 1, z: 3 });
    expect(snapToGrid(BUILDING_CATALOG.gold_vault!, 1.3, 2.7, 0)).toEqual({ x: 1.5, z: 2.5 });
    expect(snapToGrid(BUILDING_CATALOG.path!, -5.01, 2.56, 0)).toEqual({ x: -5, z: 3 });
  });

  it("snaps the rotated footprint", () => {
    expect(snapToGrid(BUILDING_CATALOG.wall!, 0.4, 0.4, 1)).toEqual({ x: 0, z: 0 });
    expect(snapToGrid({ footprintW: 3, footprintD: 2, padding: 0 }, 0.4, 0.4, 0)).toEqual({ x: 0.5, z: 0 });
    expect(snapToGrid({ footprintW: 3, footprintD: 2, padding: 0 }, 0.4, 0.4, 1)).toEqual({ x: 0, z: 0.5 });
  });

  it("lets snapped tiles sit edge to edge", () => {
    const placed = [{ buildingId: "path", x: 0, z: 0, rotationStep: 0 }];
    expect(validatePlacement(placed, "path", 2, 0, 0)).toBeNull();
    expect(validatePlacement(placed, "path", 1, 0, 0)).toBe("overlaps_existing");
    for (const footprint of Object.values(BUILDING_CATALOG)) expect(footprint.padding).toBe(0);
  });
});
