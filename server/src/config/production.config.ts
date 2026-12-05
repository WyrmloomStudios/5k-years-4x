import { BUILDING_DEFINITIONS } from "./building.config.js";

export type BuildingRequirement = Record<string, number>;

export interface RequirementView {
  building: string;
  label: string;
  level: number;
  have: number;
  met: boolean;
}

export function buildingLabel(building: string): string {
  return BUILDING_DEFINITIONS[building]?.displayName ?? building;
}

export function requirementViews(
  levels: ReadonlyMap<string, number>,
  requirement: BuildingRequirement | undefined,
): RequirementView[] {
  if (!requirement) return [];
  return Object.entries(requirement).map(([building, level]) => {
    const have = levels.get(building) ?? 0;
    return {
      building,
      label: buildingLabel(building),
      level,
      have,
      met: have >= level,
    };
  });
}

export function unmetRequirement(
  levels: ReadonlyMap<string, number>,
  requirement: BuildingRequirement | undefined,
): RequirementView | null {
  return (
    requirementViews(levels, requirement).find((view) => !view.met) ?? null
  );
}
