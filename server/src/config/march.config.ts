export const SIEGE_DEFEND_WINDOW_SECONDS = 300;

export const MIN_MARCH_DISTANCE = 0.5;

export const RETURN_SPEED_MULTIPLIER = 1.0;

export const FOLLOW_TICK_INTERVAL_MS = 1000;

export const MOMENTUM_TICK_INTERVAL_MS = 500;

export const MOMENTUM_PRUNE_EVERY_TICKS = 120;

export const MOMENTUM_FREE_TURN_DEGREES = 30;

export const MOMENTUM_TURN_RECOVERY_DEGREES_PER_SECOND = 15;

export const MOMENTUM_FULL_LOSS_TURN_DEGREES = 150;

export const MOMENTUM_HALT_GRACE_MS = 2000;

export const WEDGE_OVERRUN_DISTANCE = 6;

export const WEDGE_MIN_SWEEP = 0.001;

export const MARCH_STANDOFF_DISTANCE = 1;

export const COMBAT_CONTACT_TOLERANCE = 0.25;

export const MIN_TRAVEL_SECONDS = 0.25;

export const MIN_MARCH_SPEED_MULTIPLIER = 0.1;

export const TROOP_STANDOFF_RADIUS: Record<string, number> = {
  infantry: 1.0,
  cavalry: 1.2,
  archer: 1.0,
  siege: 1.8,
};

export const KINGDOM_STANDOFF_RADIUS = 2.0;

export const BLOCKADE_ZONE_RADIUS_MULTIPLIER = 3.0;

export const BLOCKADE_CHARGE_STOP_SHARE = 0.25;

export function computeMarchStandoffRadius(counts: {
  infantry: number;
  cavalry: number;
  archer: number;
  siege: number;
}): number {
  const radii: number[] = [];
  if (counts.infantry > 0)
    radii.push(TROOP_STANDOFF_RADIUS.infantry ?? MARCH_STANDOFF_DISTANCE);
  if (counts.cavalry > 0)
    radii.push(TROOP_STANDOFF_RADIUS.cavalry ?? MARCH_STANDOFF_DISTANCE);
  if (counts.archer > 0)
    radii.push(TROOP_STANDOFF_RADIUS.archer ?? MARCH_STANDOFF_DISTANCE);
  if (counts.siege > 0)
    radii.push(TROOP_STANDOFF_RADIUS.siege ?? MARCH_STANDOFF_DISTANCE);
  return radii.length > 0 ? Math.max(...radii) : MARCH_STANDOFF_DISTANCE;
}
