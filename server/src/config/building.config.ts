export interface UpgradeCost {
  food: number;
  wood: number;
  stone: number;
  gold: number;
  iron: number;
  durationSeconds: number;
}

export type BuildingCategory =
  | "war"
  | "economy"
  | "craft"
  | "trade"
  | "decoration";

export interface BuildingDefinition {
  type: string;
  displayName: string;
  categories: BuildingCategory[];
}

function defaults(
  type: string,
  displayName: string,
  categories: BuildingCategory[],
): BuildingDefinition {
  return { type, displayName, categories };
}

export const BUILDING_DEFINITIONS: Record<string, BuildingDefinition> = {
  castle: defaults("castle", "Castle", ["economy"]),
  farm: defaults("farm", "Farm", ["economy"]),
  lumber_mill: defaults("lumber_mill", "Lumber Mill", ["economy"]),
  mine: defaults("mine", "Mine", ["economy"]),
  iron_mine: defaults("iron_mine", "Iron Mine", ["economy"]),
  gold_vault: defaults("gold_vault", "Gold Vault", ["economy", "trade"]),
  barracks: defaults("barracks", "Barracks", ["war"]),
  smithy: defaults("smithy", "Smithy", ["craft"]),
  academy: defaults("academy", "Academy", ["economy"]),
  storehouse: defaults("storehouse", "Storehouse", ["economy", "trade"]),
  wall: defaults("wall", "Wall", ["war"]),
  hospital: defaults("hospital", "Hospital", ["war"]),
  path: defaults("path", "Path", ["decoration"]),
};

export const BUILDING_CATEGORIES: Record<string, BuildingCategory[]> =
  Object.fromEntries(
    Object.entries(BUILDING_DEFINITIONS).map(([type, def]) => [
      type,
      def.categories,
    ]),
  );

export const MAX_BUILDING_COUNT: Record<string, number> = {
  castle: 1,
  farm: 5,
  lumber_mill: 5,
  mine: 5,
  iron_mine: 5,
  gold_vault: 5,
  barracks: 1,
  smithy: 1,
  academy: 1,
  storehouse: 1,
  wall: 1,
  hospital: 1,
};

export interface BuildingCountRequirement {
  type: string;
  level: number;
  count: number;
}

export interface LevelRequirements {
  buildings?: Record<string, number>;
  buildingCounts?: BuildingCountRequirement[];
  playerLevel?: number;
}

export const MAX_BUILDING_LEVEL = 5;
export const DECORATION_MAX_LEVEL = 1;

export function isDecoration(type: string): boolean {
  return BUILDING_DEFINITIONS[type]?.categories.includes("decoration") ?? false;
}

export function maxLevelOf(type: string): number {
  return isDecoration(type) ? DECORATION_MAX_LEVEL : MAX_BUILDING_LEVEL;
}

export const UPGRADE_CONFIG: Record<string, Record<number, UpgradeCost>> = {
  castle: {
    2: {
      food: 500,
      wood: 500,
      stone: 500,
      gold: 200,
      iron: 100,
      durationSeconds: 120,
    },
    3: {
      food: 1200,
      wood: 1200,
      stone: 1200,
      gold: 500,
      iron: 100,
      durationSeconds: 300,
    },
    4: {
      food: 3000,
      wood: 3000,
      stone: 3000,
      gold: 1200,
      iron: 100,
      durationSeconds: 600,
    },
    5: {
      food: 8000,
      wood: 8000,
      stone: 8000,
      gold: 3000,
      iron: 100,
      durationSeconds: 1800,
    },
  },
  farm: {
    2: {
      food: 200,
      wood: 100,
      stone: 0,
      gold: 50,
      iron: 100,
      durationSeconds: 60,
    },
    3: {
      food: 500,
      wood: 250,
      stone: 0,
      gold: 100,
      iron: 100,
      durationSeconds: 180,
    },
    4: {
      food: 1200,
      wood: 600,
      stone: 0,
      gold: 250,
      iron: 100,
      durationSeconds: 360,
    },
    5: {
      food: 3000,
      wood: 1500,
      stone: 0,
      gold: 600,
      iron: 100,
      durationSeconds: 900,
    },
  },
  lumber_mill: {
    2: {
      food: 100,
      wood: 200,
      stone: 100,
      gold: 50,
      iron: 100,
      durationSeconds: 60,
    },
    3: {
      food: 250,
      wood: 500,
      stone: 250,
      gold: 100,
      iron: 100,
      durationSeconds: 180,
    },
    4: {
      food: 600,
      wood: 1200,
      stone: 600,
      gold: 250,
      iron: 100,
      durationSeconds: 360,
    },
    5: {
      food: 1500,
      wood: 3000,
      stone: 1500,
      gold: 600,
      iron: 100,
      durationSeconds: 900,
    },
  },
  mine: {
    2: {
      food: 100,
      wood: 100,
      stone: 200,
      gold: 50,
      iron: 100,
      durationSeconds: 60,
    },
    3: {
      food: 250,
      wood: 250,
      stone: 500,
      gold: 100,
      iron: 100,
      durationSeconds: 180,
    },
    4: {
      food: 600,
      wood: 600,
      stone: 1200,
      gold: 250,
      iron: 100,
      durationSeconds: 360,
    },
    5: {
      food: 1500,
      wood: 1500,
      stone: 3000,
      gold: 600,
      iron: 100,
      durationSeconds: 900,
    },
  },
  iron_mine: {
    2: {
      food: 100,
      wood: 100,
      stone: 200,
      gold: 50,
      iron: 100,
      durationSeconds: 60,
    },
    3: {
      food: 250,
      wood: 250,
      stone: 500,
      gold: 100,
      iron: 100,
      durationSeconds: 180,
    },
    4: {
      food: 600,
      wood: 600,
      stone: 1200,
      gold: 250,
      iron: 100,
      durationSeconds: 360,
    },
    5: {
      food: 1500,
      wood: 1500,
      stone: 3000,
      gold: 600,
      iron: 100,
      durationSeconds: 900,
    },
  },
  gold_vault: {
    2: {
      food: 200,
      wood: 200,
      stone: 200,
      gold: 100,
      iron: 100,
      durationSeconds: 90,
    },
    3: {
      food: 500,
      wood: 500,
      stone: 500,
      gold: 250,
      iron: 100,
      durationSeconds: 240,
    },
    4: {
      food: 1200,
      wood: 1200,
      stone: 1200,
      gold: 600,
      iron: 100,
      durationSeconds: 480,
    },
    5: {
      food: 3000,
      wood: 3000,
      stone: 3000,
      gold: 1500,
      iron: 100,
      durationSeconds: 1200,
    },
  },
  barracks: {
    2: {
      food: 300,
      wood: 300,
      stone: 200,
      gold: 100,
      iron: 100,
      durationSeconds: 90,
    },
    3: {
      food: 700,
      wood: 700,
      stone: 500,
      gold: 250,
      iron: 100,
      durationSeconds: 240,
    },
    4: {
      food: 1800,
      wood: 1800,
      stone: 1200,
      gold: 600,
      iron: 100,
      durationSeconds: 480,
    },
    5: {
      food: 4500,
      wood: 4500,
      stone: 3000,
      gold: 1500,
      iron: 100,
      durationSeconds: 1200,
    },
  },
  storehouse: {
    2: {
      food: 200,
      wood: 400,
      stone: 400,
      gold: 100,
      iron: 100,
      durationSeconds: 90,
    },
    3: {
      food: 500,
      wood: 1000,
      stone: 1000,
      gold: 250,
      iron: 100,
      durationSeconds: 240,
    },
    4: {
      food: 1200,
      wood: 2400,
      stone: 2400,
      gold: 600,
      iron: 100,
      durationSeconds: 480,
    },
    5: {
      food: 3000,
      wood: 6000,
      stone: 6000,
      gold: 1500,
      iron: 100,
      durationSeconds: 1200,
    },
  },
};

export const CONSTRUCT_CONFIG: Record<string, UpgradeCost> = {
  path: {
    food: 0,
    wood: 0,
    stone: 20,
    gold: 0,
    iron: 0,
    durationSeconds: 5,
  },
  castle: {
    food: 300,
    wood: 300,
    stone: 300,
    gold: 100,
    iron: 100,
    durationSeconds: 60,
  },
  farm: {
    food: 100,
    wood: 50,
    stone: 0,
    gold: 25,
    iron: 100,
    durationSeconds: 30,
  },
  lumber_mill: {
    food: 50,
    wood: 100,
    stone: 50,
    gold: 25,
    iron: 100,
    durationSeconds: 30,
  },
  mine: {
    food: 50,
    wood: 50,
    stone: 100,
    gold: 25,
    iron: 100,
    durationSeconds: 30,
  },
  iron_mine: {
    food: 50,
    wood: 50,
    stone: 100,
    gold: 25,
    iron: 100,
    durationSeconds: 30,
  },
  gold_vault: {
    food: 100,
    wood: 100,
    stone: 100,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  barracks: {
    food: 150,
    wood: 150,
    stone: 100,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  storehouse: {
    food: 100,
    wood: 200,
    stone: 200,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  smithy: {
    food: 100,
    wood: 100,
    stone: 100,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  academy: {
    food: 100,
    wood: 100,
    stone: 100,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  wall: {
    food: 100,
    wood: 100,
    stone: 200,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
  hospital: {
    food: 150,
    wood: 100,
    stone: 100,
    gold: 50,
    iron: 100,
    durationSeconds: 45,
  },
};

export const LEVEL_REQUIREMENTS: Record<
  string,
  Record<number, LevelRequirements>
> = {
  farm: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
  lumber_mill: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
  mine: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
  iron_mine: {
    1: { buildings: { castle: 2 } },
    4: { buildings: { castle: 3 } },
    5: { buildings: { castle: 4 } },
  },
  gold_vault: {
    1: { buildings: { castle: 2 } },
    4: { buildings: { castle: 3 } },
    5: { buildings: { castle: 4 } },
  },
  barracks: {
    1: { buildings: { castle: 1 } },
    3: { buildings: { castle: 2 } },
    4: { buildings: { castle: 3 } },
    5: { buildings: { castle: 4 } },
  },
  storehouse: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
};

export const CONSTRUCT_REQUIREMENTS: Record<
  string,
  Record<number, LevelRequirements>
> = {
  smithy: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
  academy: {
    1: { buildings: { castle: 1 } },
    4: { buildings: { castle: 2 } },
    5: { buildings: { castle: 3 } },
  },
  farm: {
    2: {
      buildingCounts: [{ type: "farm", level: 5, count: 1 }],
      buildings: { barracks: 1 },
    },
    3: { buildingCounts: [{ type: "farm", level: 5, count: 2 }] },
    4: { buildingCounts: [{ type: "farm", level: 5, count: 3 }] },
    5: { buildingCounts: [{ type: "farm", level: 5, count: 4 }] },
  },
  lumber_mill: {
    2: {
      buildingCounts: [{ type: "lumber_mill", level: 5, count: 1 }],
      buildings: { barracks: 1 },
    },
    3: { buildingCounts: [{ type: "lumber_mill", level: 5, count: 2 }] },
    4: { buildingCounts: [{ type: "lumber_mill", level: 5, count: 3 }] },
    5: { buildingCounts: [{ type: "lumber_mill", level: 5, count: 4 }] },
  },
  mine: {
    2: {
      buildingCounts: [{ type: "mine", level: 5, count: 1 }],
      buildings: { barracks: 1 },
    },
    3: { buildingCounts: [{ type: "mine", level: 5, count: 2 }] },
    4: { buildingCounts: [{ type: "mine", level: 5, count: 3 }] },
    5: { buildingCounts: [{ type: "mine", level: 5, count: 4 }] },
  },
  iron_mine: {
    2: {
      buildingCounts: [{ type: "iron_mine", level: 5, count: 1 }],
      buildings: { castle: 3 },
    },
    3: { buildingCounts: [{ type: "iron_mine", level: 5, count: 2 }] },
    4: { buildingCounts: [{ type: "iron_mine", level: 5, count: 3 }] },
    5: { buildingCounts: [{ type: "iron_mine", level: 5, count: 4 }] },
  },
  gold_vault: {
    2: {
      buildingCounts: [{ type: "gold_vault", level: 5, count: 1 }],
      buildings: { castle: 3 },
    },
    3: { buildingCounts: [{ type: "gold_vault", level: 5, count: 2 }] },
    4: { buildingCounts: [{ type: "gold_vault", level: 5, count: 3 }] },
    5: { buildingCounts: [{ type: "gold_vault", level: 5, count: 4 }] },
  },
};

function countAtLevel(
  existing: { type: string; level: number }[],
  type: string,
  level: number,
): number {
  return existing.filter((b) => b.type === type && b.level >= level).length;
}

function getUnmetBuildingRequirement(
  reqs: LevelRequirements | undefined,
  existing: { type: string; level: number }[],
): string | null {
  if (!reqs) return null;

  const demandLevelsByType = new Map<string, number[]>();
  const addDemand = (type: string, level: number, count: number) => {
    const levels = demandLevelsByType.get(type) ?? [];
    for (let i = 0; i < count; i++) levels.push(level);
    demandLevelsByType.set(type, levels);
  };

  for (const [type, level] of Object.entries(reqs.buildings ?? {})) {
    addDemand(type, level, 1);
  }
  for (const req of reqs.buildingCounts ?? []) {
    addDemand(req.type, req.level, req.count);
  }

  for (const [type, levels] of demandLevelsByType) {
    levels.sort((a, b) => b - a);
    for (let k = 0; k < levels.length; k++) {
      const level = levels[k]!;
      if (countAtLevel(existing, type, level) < k + 1) {
        return `requires ${k + 1}x ${type} level ${level}`;
      }
    }
  }

  return null;
}

export function getUnmetRequirement(
  buildingType: string,
  targetLevel: number,
  existing: { type: string; level: number }[],
): string | null {
  return getUnmetBuildingRequirement(
    LEVEL_REQUIREMENTS[buildingType]?.[targetLevel],
    existing,
  );
}

export function getUnmetConstructRequirement(
  buildingType: string,
  targetCount: number,
  existing: { type: string; level: number }[],
): string | null {
  return getUnmetBuildingRequirement(
    CONSTRUCT_REQUIREMENTS[buildingType]?.[targetCount],
    existing,
  );
}
