import { and, eq, gte, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  items,
  kingdomCommanderEquipment,
  kingdomCommanders,
  kingdomInventory,
  kingdoms,
  type EquipmentSlot,
} from "../db/schema.js";
import { MarchService } from "./march.service.js";
import {
  AMMUNITION_SLOT_CAPACITY,
  isAmmunitionSlot,
} from "../config/equipment.config.js";

type EquipmentTransaction = Parameters<Parameters<DB["transaction"]>[0]>[0];

export class EquipmentService {
  constructor(private readonly db: DB) {}

  async equip(
    kingdomId: string,
    kingdomCommanderId: string,
    itemId: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const owner = await this.lockOwner(tx, kingdomId, kingdomCommanderId);

      const [item] = await tx
        .select({
          type: items.type,
          equipmentSlot: items.equipmentSlot,
          requiredLevel: items.requiredLevel,
        })
        .from(items)
        .where(eq(items.id, itemId));
      if (!item) throw new Error("ITEM_NOT_FOUND");
      if (
        item.type !== "equipment" ||
        !item.equipmentSlot ||
        isAmmunitionSlot(item.equipmentSlot)
      )
        throw new Error("ITEM_NOT_EQUIPPABLE");
      if (owner.level < item.requiredLevel) throw new Error("LEVEL_TOO_LOW");

      const [worn] = await tx
        .select({
          id: kingdomCommanderEquipment.id,
          itemId: kingdomCommanderEquipment.itemId,
        })
        .from(kingdomCommanderEquipment)
        .where(
          and(
            eq(
              kingdomCommanderEquipment.kingdomCommanderId,
              kingdomCommanderId,
            ),
            eq(kingdomCommanderEquipment.slot, item.equipmentSlot),
          ),
        );
      if (worn?.itemId === itemId) return;

      await takeFromInventory(tx, kingdomId, itemId, 1);

      if (worn) {
        await returnToInventory(tx, kingdomId, worn.itemId, 1);
        await tx
          .update(kingdomCommanderEquipment)
          .set({ itemId, equippedAt: new Date() })
          .where(eq(kingdomCommanderEquipment.id, worn.id));
      } else {
        await tx.insert(kingdomCommanderEquipment).values({
          kingdomCommanderId,
          slot: item.equipmentSlot,
          itemId,
        });
      }
    });
  }

  async unequip(
    kingdomId: string,
    kingdomCommanderId: string,
    slot: EquipmentSlot,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lockOwner(tx, kingdomId, kingdomCommanderId);
      const [removed] = await tx
        .delete(kingdomCommanderEquipment)
        .where(
          and(
            eq(
              kingdomCommanderEquipment.kingdomCommanderId,
              kingdomCommanderId,
            ),
            eq(kingdomCommanderEquipment.slot, slot),
          ),
        )
        .returning({
          itemId: kingdomCommanderEquipment.itemId,
          quantity: kingdomCommanderEquipment.quantity,
        });
      if (!removed) throw new Error("SLOT_EMPTY");
      await returnToInventory(tx, kingdomId, removed.itemId, removed.quantity);
    });
  }

  async loadAmmunition(
    kingdomId: string,
    kingdomCommanderId: string,
    itemId: string,
    quantity: number,
  ): Promise<void> {
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > AMMUNITION_SLOT_CAPACITY
    )
      throw new Error("INVALID_QUANTITY");

    await this.db.transaction(async (tx) => {
      const owner = await this.lockOwner(tx, kingdomId, kingdomCommanderId);

      const [item] = await tx
        .select({
          type: items.type,
          equipmentSlot: items.equipmentSlot,
          requiredLevel: items.requiredLevel,
        })
        .from(items)
        .where(eq(items.id, itemId));
      if (!item) throw new Error("ITEM_NOT_FOUND");
      if (item.type !== "ammunition" || !isAmmunitionSlot(item.equipmentSlot))
        throw new Error("ITEM_NOT_AMMUNITION");
      if (owner.level < item.requiredLevel) throw new Error("LEVEL_TOO_LOW");

      const [loaded] = await tx
        .select({
          id: kingdomCommanderEquipment.id,
          itemId: kingdomCommanderEquipment.itemId,
          quantity: kingdomCommanderEquipment.quantity,
        })
        .from(kingdomCommanderEquipment)
        .where(
          and(
            eq(
              kingdomCommanderEquipment.kingdomCommanderId,
              kingdomCommanderId,
            ),
            eq(kingdomCommanderEquipment.slot, item.equipmentSlot),
          ),
        );
      const topUp = loaded?.itemId === itemId;
      const total = (topUp ? loaded.quantity : 0) + quantity;
      if (total > AMMUNITION_SLOT_CAPACITY)
        throw new Error("AMMUNITION_SLOT_FULL");

      await takeFromInventory(tx, kingdomId, itemId, quantity);

      if (loaded && !topUp)
        await returnToInventory(tx, kingdomId, loaded.itemId, loaded.quantity);
      if (loaded) {
        await tx
          .update(kingdomCommanderEquipment)
          .set({ itemId, quantity: total, equippedAt: new Date() })
          .where(eq(kingdomCommanderEquipment.id, loaded.id));
      } else {
        await tx.insert(kingdomCommanderEquipment).values({
          kingdomCommanderId,
          slot: item.equipmentSlot,
          itemId,
          quantity: total,
        });
      }
    });
  }

  private async lockOwner(
    tx: EquipmentTransaction,
    kingdomId: string,
    kingdomCommanderId: string,
  ): Promise<{ commanderId: string; level: number }> {
    await tx
      .select({ id: kingdoms.id })
      .from(kingdoms)
      .where(eq(kingdoms.id, kingdomId))
      .for("update");
    const [owner] = await tx
      .select({
        commanderId: kingdomCommanders.commanderId,
        level: kingdomCommanders.level,
      })
      .from(kingdomCommanders)
      .where(
        and(
          eq(kingdomCommanders.id, kingdomCommanderId),
          eq(kingdomCommanders.kingdomId, kingdomId),
        ),
      );
    if (!owner) throw new Error("KINGDOM_COMMANDER_NOT_FOUND");
    await MarchService.assertCommandersFree(tx, kingdomId, [owner.commanderId]);
    return owner;
  }
}

async function takeFromInventory(
  tx: EquipmentTransaction,
  kingdomId: string,
  itemId: string,
  quantity: number,
): Promise<void> {
  const [taken] = await tx
    .update(kingdomInventory)
    .set({
      quantity: sql`${kingdomInventory.quantity} - ${quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(kingdomInventory.kingdomId, kingdomId),
        eq(kingdomInventory.itemId, itemId),
        gte(kingdomInventory.quantity, quantity),
      ),
    )
    .returning({ quantity: kingdomInventory.quantity });
  if (!taken) throw new Error("NOT_ENOUGH_ITEMS");
}

async function returnToInventory(
  tx: EquipmentTransaction,
  kingdomId: string,
  itemId: string,
  quantity: number,
): Promise<void> {
  if (quantity <= 0) return;
  await tx
    .insert(kingdomInventory)
    .values({ kingdomId, itemId, quantity })
    .onConflictDoUpdate({
      target: [kingdomInventory.kingdomId, kingdomInventory.itemId],
      set: {
        quantity: sql`${kingdomInventory.quantity} + ${quantity}`,
        updatedAt: new Date(),
      },
    });
}
