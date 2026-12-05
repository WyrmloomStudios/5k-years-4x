import {
  BUILDING_DEFINITIONS,
  CONSTRUCT_CONFIG,
  CONSTRUCT_REQUIREMENTS,
  LEVEL_REQUIREMENTS,
  MAX_BUILDING_COUNT,
  MAX_BUILDING_LEVEL,
  maxLevelOf,
  UPGRADE_CONFIG,
  type BuildingCategory,
  type LevelRequirements,
  type UpgradeCost,
} from "./building.config.js";
import {
  BASE_PRODUCTION,
  BUILDING_PRODUCTION,
  type ProductionRates,
} from "./building-production.config.js";
import { SECURE_STORAGE_BY_LEVEL } from "./building-storage.config.js";
import { BUILDING_CATALOG, CITY_BOUNDS, GRID_SIZE } from "./building-placement.config.js";

export interface BuildingLevelConfig {
  level: number;
  production: ProductionRates;
  secureStorage: number;
  costToReach: UpgradeCost | null;
  requirementsToReach: LevelRequirements | null;
}

export interface BuildingFootprintConfig {
  width: number;
  depth: number;
  padding: number;
}

export interface CityBoundsConfig {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BuildingTypeConfig {
  type: string;
  displayName: string;
  categories: BuildingCategory[];
  maxLevel: number;
  maxCount: number | null;
  footprint: BuildingFootprintConfig;
  constructCost: UpgradeCost;
  constructRequirements: Record<number, LevelRequirements>;
  levels: BuildingLevelConfig[];
}

export interface BuildingConfigResponse {
  maxLevel: number;
  baseProduction: ProductionRates;
  gridSize: number;
  cityBounds: CityBoundsConfig;
  buildings: BuildingTypeConfig[];
}

function footprintOf(type: string): BuildingFootprintConfig {
  const footprint = BUILDING_CATALOG[type];
  if (!footprint) throw new Error(`Building type ${type} has no placement footprint`);
  return {
    width: footprint.footprintW,
    depth: footprint.footprintD,
    padding: footprint.padding,
  };
}

function fullProduction(
  partial: Partial<ProductionRates> | undefined,
): ProductionRates {
  return {
    foodPerHour: partial?.foodPerHour ?? 0,
    woodPerHour: partial?.woodPerHour ?? 0,
    stonePerHour: partial?.stonePerHour ?? 0,
    ironPerHour: partial?.ironPerHour ?? 0,
    goldPerHour: partial?.goldPerHour ?? 0,
  };
}

let cached: BuildingConfigResponse | null = null;

export function buildBuildingConfig(): BuildingConfigResponse {
  if (cached) return cached;

  const buildings: BuildingTypeConfig[] = Object.entries(CONSTRUCT_CONFIG).map(
    ([type, constructCost]) => {
      const levels: BuildingLevelConfig[] = [];
      for (let level = 1; level <= maxLevelOf(type); level++) {
        levels.push({
          level,
          production: fullProduction(BUILDING_PRODUCTION[type]?.[level]),
          secureStorage:
            type === "storehouse" ? (SECURE_STORAGE_BY_LEVEL[level] ?? 0) : 0,
          costToReach:
            level === 1 ? null : (UPGRADE_CONFIG[type]?.[level] ?? null),
          requirementsToReach: LEVEL_REQUIREMENTS[type]?.[level] ?? null,
        });
      }
      const def = BUILDING_DEFINITIONS[type];
      return {
        type,
        displayName: def?.displayName ?? type,
        categories: def?.categories ?? [],
        maxLevel: maxLevelOf(type),
        maxCount: MAX_BUILDING_COUNT[type] ?? null,
        footprint: footprintOf(type),
        constructCost,
        constructRequirements: CONSTRUCT_REQUIREMENTS[type] ?? {},
        levels,
      };
    },
  );

  cached = {
    maxLevel: MAX_BUILDING_LEVEL,
    baseProduction: BASE_PRODUCTION,
    gridSize: GRID_SIZE,
    cityBounds: { ...CITY_BOUNDS },
    buildings,
  };
  return cached;
}

export function getBuildingTypeConfig(type: string): BuildingTypeConfig | null {
  return buildBuildingConfig().buildings.find((b) => b.type === type) ?? null;
}
