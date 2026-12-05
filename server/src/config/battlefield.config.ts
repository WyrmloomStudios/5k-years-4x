export const BATTLEFIELD_CONFIG = {
  CELL_SIZE: 4,
  FLUSH_SECONDS: 5,
  HALF_LIFE_HOURS: 6,
  FLOOR_CASUALTIES: 5,
  DECAY_SWEEP_SECONDS: 300,
  VIEWPORT_MAX_WIDTH: 100,
  VIEWPORT_MAX_HEIGHT: 100,
} as const;

export function battlefieldDecayFactor(elapsedMs: number): number {
  const halfLifeMs = BATTLEFIELD_CONFIG.HALF_LIFE_HOURS * 3600 * 1000;
  if (elapsedMs <= 0) return 1;
  return Math.pow(0.5, elapsedMs / halfLifeMs);
}
