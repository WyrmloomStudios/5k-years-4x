import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  items,
  kingdomCommanderEquipment,
  kingdomCommanders,
  type EquipmentSlot,
  type GearAttributes,
  type SkillEffect,
} from "../db/schema.js";
import {
  SCALED_ATTRIBUTES,
  applyCommanderScaling,
} from "../config/commander.config.js";
import type { AttributeValues, EquippedSkill } from "./skill-effect.js";

export interface GearPiece {
  kingdomCommanderId: string;
  commanderId: string;
  slot: EquipmentSlot;
  itemId: string;
  key: string;
  name: string;
  iconKey: string;
  rarity: string;
  requiredLevel: number;
  quantity: number;
  attributes: GearAttributes;
  equipEffects: SkillEffect[];
}

type GearExecutor = Pick<DB, "select">;

const gearColumns = {
  kingdomCommanderId: kingdomCommanderEquipment.kingdomCommanderId,
  commanderId: kingdomCommanders.commanderId,
  slot: kingdomCommanderEquipment.slot,
  itemId: items.id,
  key: items.key,
  name: items.name,
  iconKey: items.iconKey,
  rarity: items.rarity,
  requiredLevel: items.requiredLevel,
  quantity: kingdomCommanderEquipment.quantity,
  attributes: items.attributes,
  equipEffects: items.equipEffects,
} as const;

export async function gearOfCommanders(
  executor: GearExecutor,
  kingdomId: string,
  commanderIds: readonly string[],
): Promise<GearPiece[]> {
  if (commanderIds.length === 0) return [];
  return executor
    .select(gearColumns)
    .from(kingdomCommanderEquipment)
    .innerJoin(
      kingdomCommanders,
      eq(kingdomCommanderEquipment.kingdomCommanderId, kingdomCommanders.id),
    )
    .innerJoin(items, eq(kingdomCommanderEquipment.itemId, items.id))
    .where(
      and(
        eq(kingdomCommanders.kingdomId, kingdomId),
        inArray(kingdomCommanders.commanderId, [...commanderIds]),
      ),
    )
    .orderBy(kingdomCommanderEquipment.slot);
}

export async function gearOfKingdomCommanders(
  executor: GearExecutor,
  kingdomCommanderIds: readonly string[],
): Promise<GearPiece[]> {
  if (kingdomCommanderIds.length === 0) return [];
  return executor
    .select(gearColumns)
    .from(kingdomCommanderEquipment)
    .innerJoin(
      kingdomCommanders,
      eq(kingdomCommanderEquipment.kingdomCommanderId, kingdomCommanders.id),
    )
    .innerJoin(items, eq(kingdomCommanderEquipment.itemId, items.id))
    .where(
      inArray(kingdomCommanderEquipment.kingdomCommanderId, [
        ...kingdomCommanderIds,
      ]),
    )
    .orderBy(kingdomCommanderEquipment.slot);
}

export function gearAttributePoints(
  pieces: readonly Pick<GearPiece, "attributes">[],
): GearAttributes {
  const total: GearAttributes = {};
  for (const piece of pieces)
    for (const attribute of SCALED_ATTRIBUTES) {
      const points = piece.attributes[attribute];
      if (typeof points === "number" && points !== 0)
        total[attribute] = (total[attribute] ?? 0) + points;
    }
  return total;
}

export function gearAttributesByKingdomCommanderId(
  pieces: readonly GearPiece[],
): Map<string, GearAttributes> {
  const piecesByOwner = new Map<string, GearPiece[]>();
  for (const piece of pieces) {
    const owned = piecesByOwner.get(piece.kingdomCommanderId) ?? [];
    owned.push(piece);
    piecesByOwner.set(piece.kingdomCommanderId, owned);
  }
  const totals = new Map<string, GearAttributes>();
  for (const [owner, owned] of piecesByOwner)
    totals.set(owner, gearAttributePoints(owned));
  return totals;
}

export function effectiveAttributes<
  T extends Partial<Record<(typeof SCALED_ATTRIBUTES)[number], number>>,
>(base: T, level: number, starCount: number, gear: GearAttributes = {}): T {
  const scaled: Record<string, unknown> = {
    ...applyCommanderScaling(base, level, starCount),
  };
  for (const attribute of SCALED_ATTRIBUTES) {
    const value = scaled[attribute];
    const points = gear[attribute] ?? 0;
    if (typeof value === "number")
      scaled[attribute] = Math.max(0, value + points);
    else if (points !== 0) scaled[attribute] = Math.max(0, points);
  }
  return scaled as T;
}

export function gearKit(
  pieces: readonly GearPiece[],
  attributes: AttributeValues,
): EquippedSkill[] {
  return pieces
    .filter((piece) => piece.quantity > 0 && piece.equipEffects.length > 0)
    .map((piece) => ({
      skillId: piece.itemId,
      name: piece.name,
      type: "passive" as const,
      targetType: "self" as const,
      rageRequirement: 0,
      animationKey: null,
      iconKey: piece.iconKey,
      level: 1,
      effects: piece.equipEffects,
      attributes,
    }));
}

export async function commanderGearAttributes(
  executor: GearExecutor,
  kingdomId: string,
  commanderId: string,
): Promise<GearAttributes> {
  return gearAttributePoints(
    await gearOfCommanders(executor, kingdomId, [commanderId]),
  );
}
