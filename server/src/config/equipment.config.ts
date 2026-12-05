import type { EquipmentSlot } from "../db/schema.js";

export const AMMUNITION_SLOTS = [
  "arrows",
  "bolts",
] as const satisfies readonly EquipmentSlot[];
export type AmmunitionSlot = (typeof AMMUNITION_SLOTS)[number];

export const AMMUNITION_SLOT_CAPACITY = 1000;

export function isAmmunitionSlot(
  slot: string | null | undefined,
): slot is AmmunitionSlot {
  return slot != null && (AMMUNITION_SLOTS as readonly string[]).includes(slot);
}
