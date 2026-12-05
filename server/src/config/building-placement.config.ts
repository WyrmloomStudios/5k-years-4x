export interface BuildingFootprint {
  footprintW: number;
  footprintD: number;
  padding: number;
}

export const BUILDING_CATALOG: Record<string, BuildingFootprint> = {
  castle: { footprintW: 6, footprintD: 6, padding: 0 },
  farm: { footprintW: 4, footprintD: 4, padding: 0 },
  lumber_mill: { footprintW: 4, footprintD: 4, padding: 0 },
  mine: { footprintW: 4, footprintD: 4, padding: 0 },
  iron_mine: { footprintW: 4, footprintD: 4, padding: 0 },
  gold_vault: { footprintW: 3, footprintD: 3, padding: 0 },
  barracks: { footprintW: 5, footprintD: 5, padding: 0 },
  storehouse: { footprintW: 4, footprintD: 4, padding: 0 },
  smithy: { footprintW: 4, footprintD: 4, padding: 0 },
  path: { footprintW: 2, footprintD: 2, padding: 0 },
  academy: { footprintW: 5, footprintD: 5, padding: 0 },
  hospital: { footprintW: 5, footprintD: 5, padding: 0 },
  wall: { footprintW: 6, footprintD: 2, padding: 0 },
};

export const GRID_SIZE = 1;

export const CITY_BOUNDS = {
  minX: -30,
  maxX: 30,
  minZ: -30,
  maxZ: 30,
} as const;

export interface PlacedBuilding {
  buildingId: string;
  x: number;
  z: number;
  rotationStep: number;
}

interface FootprintRect {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export function getFootprintRect(
  fp: BuildingFootprint,
  x: number,
  z: number,
  rotationStep: number,
): FootprintRect {
  let w = fp.footprintW;
  let d = fp.footprintD;

  if (rotationStep % 2 === 1) [w, d] = [d, w];

  w += fp.padding * 2;
  d += fp.padding * 2;

  return {
    xMin: x - w / 2,
    xMax: x + w / 2,
    zMin: z - d / 2,
    zMax: z + d / 2,
  };
}

function snapAxis(value: number, size: number): number {
  const cells = Math.round(size / GRID_SIZE);
  const half = cells % 2 === 1 ? GRID_SIZE / 2 : 0;
  return Math.round((value - half) / GRID_SIZE) * GRID_SIZE + half;
}

export function snapToGrid(
  fp: BuildingFootprint,
  x: number,
  z: number,
  rotationStep: number,
): { x: number; z: number } {
  let w = fp.footprintW;
  let d = fp.footprintD;
  if (rotationStep % 2 === 1) [w, d] = [d, w];
  return { x: snapAxis(x, w), z: snapAxis(z, d) };
}

export function rectsOverlap(a: FootprintRect, b: FootprintRect): boolean {
  return (
    a.xMin < b.xMax && a.xMax > b.xMin && a.zMin < b.zMax && a.zMax > b.zMin
  );
}

export type PlacementFailure =
  | "unknown_building"
  | "out_of_bounds"
  | "overlaps_existing"
  | null;

export function validatePlacement(
  existing: PlacedBuilding[],
  buildingId: string,
  x: number,
  z: number,
  rotationStep: number,
  ignoreIndex: number = -1,
): PlacementFailure {
  const fp = BUILDING_CATALOG[buildingId];
  if (!fp) return "unknown_building";

  if (!Number.isFinite(x) || !Number.isFinite(z)) return "out_of_bounds";
  if (!Number.isInteger(rotationStep) || rotationStep < 0 || rotationStep > 3)
    return "unknown_building";

  const candidate = getFootprintRect(fp, x, z, rotationStep);

  if (
    candidate.xMin < CITY_BOUNDS.minX ||
    candidate.xMax > CITY_BOUNDS.maxX ||
    candidate.zMin < CITY_BOUNDS.minZ ||
    candidate.zMax > CITY_BOUNDS.maxZ
  ) {
    return "out_of_bounds";
  }

  for (let i = 0; i < existing.length; i++) {
    if (i === ignoreIndex) continue;

    const otherFp = BUILDING_CATALOG[existing[i]!.buildingId];
    if (!otherFp) continue;

    const otherRect = getFootprintRect(
      otherFp,
      existing[i]!.x,
      existing[i]!.z,
      existing[i]!.rotationStep,
    );

    if (rectsOverlap(candidate, otherRect)) return "overlaps_existing";
  }

  return null;
}
