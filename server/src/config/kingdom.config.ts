export const WORLD_MAP_SIZE = 1000;
export const KINGDOM_CLEAR_RADIUS = 6;
export const KINGDOM_MIN_SPACING = KINGDOM_CLEAR_RADIUS * 2;
export const KINGDOM_PLACEMENT_ATTEMPTS = 60;
export const KINGDOM_PLACEMENT_RETRIES = 3;
export const MAP_LOCK_ATTEMPTS = 10;
export const MAP_LOCK_RETRY_MS = 100;

export const DEV_KINGDOM_CLUSTER = {
  originX: 500,
  originY: 500,
  spacing: 16,
  columns: 5,
  searchRadius: 12,
  tolerance: 4,
} as const;

export const DEV_STARTING_RESOURCES = {
  food: 100_000,
  wood: 100_000,
  stone: 100_000,
  iron: 100_000,
  gold: 100_000,
} as const;

export const KINGDOM_VIEWPORT_MAX_WIDTH = 100;
export const KINGDOM_VIEWPORT_MAX_HEIGHT = 100;
