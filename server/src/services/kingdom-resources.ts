import { eq, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { items, kingdomInventory, kingdoms } from "../db/schema.js";
import { inArray } from "drizzle-orm";
import { KINGDOM_RESOURCE_COLUMN } from "../config/gathering.config.js";
import type { ResourceKey } from "../config/resource-node.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { buildResourceSnapshot } from "./resource-snapshot.js";

type Executor = Pick<DB, "update" | "insert" | "select">;

export async function grantMaterials(
  executor: Executor,
  kingdomId: string,
  materials: Record<string, number>,
): Promise<void> {
  const keys = Object.keys(materials).filter((key) => materials[key]! > 0);
  if (keys.length === 0) return;
  const rows = await executor
    .select({ id: items.id, key: items.key })
    .from(items)
    .where(inArray(items.key, keys));
  const missing = keys.filter((key) => !rows.some((row) => row.key === key));
  if (missing.length > 0) {
    throw new Error(`UNKNOWN_MATERIAL_ITEMS: ${missing.join(", ")}`);
  }
  for (const row of rows) {
    const quantity = materials[row.key]!;
    await executor
      .insert(kingdomInventory)
      .values({ kingdomId, itemId: row.id, quantity })
      .onConflictDoUpdate({
        target: [kingdomInventory.kingdomId, kingdomInventory.itemId],
        set: {
          quantity: sql`${kingdomInventory.quantity} + ${quantity}`,
          updatedAt: new Date(),
        },
      });
  }
}

export async function creditKingdomResource(
  executor: Executor,
  kingdomId: string,
  resource: ResourceKey,
  amount: number,
): Promise<void> {
  if (amount <= 0) return;
  const column = KINGDOM_RESOURCE_COLUMN[resource];
  await executor
    .update(kingdoms)
    .set({ [resource]: sql`${column} + ${Math.floor(amount)}` })
    .where(eq(kingdoms.id, kingdomId));
}

export async function pushKingdomResources(
  db: DB,
  kingdomId: string,
): Promise<void> {
  const kingdom = await db.query.kingdoms.findFirst({
    where: eq(kingdoms.id, kingdomId),
  });
  if (kingdom?.playerId) {
    roomRegistry.sendKingdomResources(
      kingdom.playerId,
      buildResourceSnapshot(kingdom),
    );
  }
}
