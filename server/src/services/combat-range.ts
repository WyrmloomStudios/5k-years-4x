import { BATTLE_CONFIG } from "../config/battle.config.js";
import { COMBAT_CONTACT_TOLERANCE } from "../config/march.config.js";

export interface RangedGroup {
  type: string;
  count: number;
  attackRange: number;
}

export function isBacklineType(type: string): boolean {
  return BATTLE_CONFIG.BACKLINE_TYPES.includes(type);
}

export function reachOf(groups: RangedGroup[]): number {
  let reach = 0;
  for (const group of groups) {
    if (group.count > 0 && group.attackRange > reach) reach = group.attackRange;
  }
  return reach;
}

export function holdRangeOf(groups: RangedGroup[]): number {
  let shortest = Infinity;
  for (const group of groups) {
    if (group.count <= 0) continue;
    if (!isBacklineType(group.type)) return 0;
    if (group.attackRange < shortest) shortest = group.attackRange;
  }
  return Number.isFinite(shortest) ? shortest : 0;
}

export function canReach(attackRange: number, edgeDistance: number): boolean {
  return attackRange + COMBAT_CONTACT_TOLERANCE >= edgeDistance;
}
