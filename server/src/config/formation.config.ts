export type TroopTypeKey =
  "infantry" | "cavalry" | "archer" | "spearmen" | "siege";

export interface FormationRule {
  requiresTroopTypes: readonly TroopTypeKey[];
  minTroopShare: number;
  formSeconds: number;
  unformSeconds: number;
  frontArcDegrees: number;
  rearArcDegrees: number;
  frontDamageTaken: number;
  frontCavalryDamageTaken: number;
  rearDamageTaken: number;
  holdsWhileMoving: boolean;
  stopsCharges: boolean;
}

export const FORMATIONS = {
  spear_wall: {
    requiresTroopTypes: ["spearmen"],
    minTroopShare: 0.9,
    formSeconds: 8,
    unformSeconds: 6,
    frontArcDegrees: 60,
    rearArcDegrees: 120,
    frontDamageTaken: 0.7,
    frontCavalryDamageTaken: 0.45,
    rearDamageTaken: 1.7,
    holdsWhileMoving: false,
    stopsCharges: true,
  },
  wedge: {
    requiresTroopTypes: ["cavalry"],
    minTroopShare: 0.9,
    formSeconds: 4,
    unformSeconds: 2,
    frontArcDegrees: 60,
    rearArcDegrees: 120,
    frontDamageTaken: 1,
    frontCavalryDamageTaken: 1,
    rearDamageTaken: 1,
    holdsWhileMoving: true,
    stopsCharges: false,
  },
} as const satisfies Record<string, FormationRule>;

export type FormationKey = keyof typeof FORMATIONS;

export const NO_FORMATION = "none";

export type MarchFormation = FormationKey | typeof NO_FORMATION;

export type FormationPhase = "none" | "forming" | "formed" | "unforming";

export function isFormationKey(value: string): value is FormationKey {
  return Object.prototype.hasOwnProperty.call(FORMATIONS, value);
}

export function holdsWhileMoving(key: string): boolean {
  return isFormationKey(key) && FORMATIONS[key].holdsWhileMoving;
}

export function stopsCharges(key: string): boolean {
  return isFormationKey(key) && FORMATIONS[key].stopsCharges;
}

export const MOVING_FORMATION_KEYS: readonly string[] = Object.keys(
  FORMATIONS,
).filter((key) => holdsWhileMoving(key));

export const WEDGE_FORMATION = "wedge";
