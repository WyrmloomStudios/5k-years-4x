import type { DB } from "../db/index.js";
import {
  items,
  itemUseRequests,
  kingdomCommanders,
  kingdomInventory,
  kingdoms,
  trainingQueues,
} from "../db/schema.js";
import { and, eq, gt, gte, sql } from "drizzle-orm";
import { scheduleTrainingCompletion } from "../schedulers/troop.scheduler.js";
import {
  RESOURCE_COLUMNS,
  RESOURCE_KEYS,
  type Resource,
} from "../config/resource.config.js";
import { applyCommanderXp } from "../config/commander.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { buildResourceSnapshot } from "./resource-snapshot.js";
import { standingStatLines } from "./skill-effect.js";

export type ItemCategory =
  | "resources"
  | "speedups"
  | "equipment"
  | "materials"
  | "ammunition"
  | "medals"
  | "other";

export type ItemTarget = "trainingQueue" | "commander";

export const MAX_USE_QUANTITY = 99_999;

const CATEGORY_ORDER: ItemCategory[] = [
  "resources",
  "speedups",
  "equipment",
  "materials",
  "ammunition",
  "medals",
  "other",
];

const RESOURCE_ORDER = ["food", "wood", "stone", "gold"];
const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "legendary"];

export function itemCategory(
  type: string,
  effect: { kind?: string } | null | undefined,
): ItemCategory {
  if (
    effect?.kind === "resource_crate" ||
    effect?.kind === "random_resource_crate"
  )
    return "resources";
  if (effect?.kind?.startsWith("speedup_")) return "speedups";
  if (type === "equipment") return "equipment";
  if (type === "material") return "materials";
  if (type === "ammunition") return "ammunition";
  if (type === "medal") return "medals";
  return "other";
}

export interface UseTarget {
  trainingQueueId?: string | undefined;
  commanderId?: string | undefined;
}

interface ItemEffect {
  kind: string;
  [key: string]: unknown;
}

interface EffectContext {
  tx: any;
  kingdomId: string;
  effect: ItemEffect;
  target: UseTarget;
  quantity: number;
}

type PostCommit = () => void;

interface EffectResult {
  postCommit?: PostCommit;
  data?: Record<string, unknown>;
}

type EffectHandler = (ctx: EffectContext) => Promise<EffectResult>;

interface EffectDescriptor {
  handler: EffectHandler;
  bulkable: boolean;
  target?: ItemTarget;
}

export function isEffectUsable(
  effect: { kind?: string } | null | undefined,
): boolean {
  return !!effect?.kind && effect.kind in EFFECT_HANDLERS;
}

export class ItemService {
  constructor(private readonly db: DB) {}

  async getKingdomInventory(kingdomId: string) {
    const rows = await this.db
      .select({
        id: kingdomInventory.id,
        itemId: kingdomInventory.itemId,
        key: items.key,
        name: items.name,
        description: items.description,
        iconKey: items.iconKey,
        type: items.type,
        rarity: items.rarity,
        quantity: kingdomInventory.quantity,
        effect: items.effect,
      })
      .from(kingdomInventory)
      .innerJoin(items, eq(kingdomInventory.itemId, items.id))
      .where(
        and(
          eq(kingdomInventory.kingdomId, kingdomId),
          gt(kingdomInventory.quantity, 0),
        ),
      );

    return rows
      .map(({ effect, ...rest }) => {
        const descriptor = effect?.kind
          ? EFFECT_HANDLERS[effect.kind]
          : undefined;
        return {
          ...rest,
          category: itemCategory(rest.type, effect),
          kind: effect?.kind ?? null,
          amount: typeof effect?.amount === "number" ? effect.amount : null,
          durationSeconds:
            typeof effect?.durationSeconds === "number"
              ? effect.durationSeconds
              : null,
          resource:
            typeof effect?.resource === "string" ? effect.resource : null,
          usable: descriptor !== undefined,
          bulkUsable: descriptor?.bulkable ?? false,
          target: descriptor?.target ?? null,
        };
      })
      .sort(compareInventoryEntries);
  }

  async getInventoryItemDetail(kingdomId: string, itemId: string) {
    const [row] = await this.db
      .select({
        id: kingdomInventory.id,
        itemId: kingdomInventory.itemId,
        key: items.key,
        name: items.name,
        description: items.description,
        iconKey: items.iconKey,
        type: items.type,
        equipmentSlot: items.equipmentSlot,
        rarity: items.rarity,
        stackSize: items.stackSize,
        value: items.value,
        requiredLevel: items.requiredLevel,
        attributes: items.attributes,
        equipEffects: items.equipEffects,
        effect: items.effect,
        quantity: kingdomInventory.quantity,
      })
      .from(kingdomInventory)
      .innerJoin(items, eq(kingdomInventory.itemId, items.id))
      .where(
        and(
          eq(kingdomInventory.kingdomId, kingdomId),
          eq(kingdomInventory.itemId, itemId),
        ),
      );

    if (!row) return null;
    const { equipEffects, ...detail } = row;
    return {
      ...detail,
      statLines: standingStatLines(equipEffects),
      usable: isEffectUsable(row.effect),
    };
  }

  async grantItem(
    kingdomId: string,
    itemId: string,
    quantity: number,
    executor: Pick<DB, "insert"> = this.db,
  ) {
    if (quantity <= 0) throw new Error("INVALID_QUANTITY");

    const [row] = await executor
      .insert(kingdomInventory)
      .values({ kingdomId, itemId, quantity })
      .onConflictDoUpdate({
        target: [kingdomInventory.kingdomId, kingdomInventory.itemId],
        set: {
          quantity: sql`${kingdomInventory.quantity} + ${quantity}`,
          updatedAt: new Date(),
        },
      })
      .returning({ quantity: kingdomInventory.quantity });

    return row;
  }

  async useItem(
    kingdomId: string,
    itemId: string,
    quantity: number,
    target: UseTarget,
    idempotencyKey?: string,
  ) {
    if (quantity <= 0) throw new Error("INVALID_QUANTITY");

    if (idempotencyKey) {
      const prior = await this.db.query.itemUseRequests.findFirst({
        where: eq(itemUseRequests.id, idempotencyKey),
      });
      if (prior) {
        if (prior.kingdomId !== kingdomId) {
          throw new Error("IDEMPOTENCY_KEY_CONFLICT");
        }
        return prior.result as UseItemResult;
      }
    }

    const item = await this.db.query.items.findFirst({
      where: eq(items.id, itemId),
    });
    if (!item) throw new Error("ITEM_NOT_FOUND");
    if (!item.effect) throw new Error("ITEM_NOT_USABLE");

    const descriptor = EFFECT_HANDLERS[item.effect.kind];
    if (!descriptor) throw new Error("EFFECT_NOT_SUPPORTED");
    if (!descriptor.bulkable && quantity > 1) {
      throw new Error("NOT_BULK_USABLE");
    }

    let response: UseItemResult;
    let postCommit: PostCommit | undefined;

    await this.db.transaction(async (tx) => {
      if (idempotencyKey) {
        const [reserved] = await tx
          .insert(itemUseRequests)
          .values({ id: idempotencyKey, kingdomId, result: {} })
          .onConflictDoNothing()
          .returning({ id: itemUseRequests.id });
        if (!reserved) throw new Error("DUPLICATE_REQUEST");
      }

      const [row] = await tx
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

      if (!row) throw new Error("NOT_ENOUGH_ITEMS");

      const result = await descriptor.handler({
        tx,
        kingdomId,
        effect: item.effect as ItemEffect,
        target,
        quantity,
      });
      postCommit = result.postCommit;

      response = {
        itemId,
        used: quantity,
        remaining: row.quantity,
        kind: item.effect!.kind,
        result: result.data ?? {},
      };

      if (idempotencyKey) {
        await tx
          .update(itemUseRequests)
          .set({ result: response })
          .where(eq(itemUseRequests.id, idempotencyKey));
      }
    });

    postCommit?.();

    return response!;
  }
}

export interface UseItemResult {
  itemId: string;
  used: number;
  remaining: number;
  kind: string;
  result: Record<string, unknown>;
}

const EFFECT_HANDLERS: Record<string, EffectDescriptor> = {
  speedup_training: {
    handler: handleSpeedupTraining,
    bulkable: true,
    target: "trainingQueue",
  },
  resource_crate: { handler: handleResourceCrate, bulkable: true },
  random_resource_crate: {
    handler: handleRandomResourceCrate,
    bulkable: true,
  },
  commander_xp: {
    handler: handleCommanderXp,
    bulkable: true,
    target: "commander",
  },
};

interface SortableEntry {
  category: ItemCategory;
  resource: string | null;
  amount: number | null;
  durationSeconds: number | null;
  rarity: string;
  name: string;
}

function rankOf(order: string[], value: string | null): number {
  const index = value === null ? -1 : order.indexOf(value);
  return index < 0 ? order.length : index;
}

export function compareInventoryEntries(
  first: SortableEntry,
  second: SortableEntry,
): number {
  return (
    rankOf(CATEGORY_ORDER, first.category) -
      rankOf(CATEGORY_ORDER, second.category) ||
    rankOf(RESOURCE_ORDER, first.resource) -
      rankOf(RESOURCE_ORDER, second.resource) ||
    (second.amount ?? second.durationSeconds ?? 0) -
      (first.amount ?? first.durationSeconds ?? 0) ||
    rankOf(RARITY_ORDER, second.rarity) - rankOf(RARITY_ORDER, first.rarity) ||
    first.name.localeCompare(second.name)
  );
}

async function handleCommanderXp(ctx: EffectContext): Promise<EffectResult> {
  const { tx, kingdomId, effect, target, quantity } = ctx;

  const commanderId = target.commanderId;
  if (!commanderId) throw new Error("MISSING_TARGET");

  const gainedXp = (Number(effect.amount) || 0) * quantity;

  const [commander] = await tx
    .select({
      level: kingdomCommanders.level,
      experience: kingdomCommanders.experience,
    })
    .from(kingdomCommanders)
    .where(
      and(
        eq(kingdomCommanders.id, commanderId),
        eq(kingdomCommanders.kingdomId, kingdomId),
      ),
    )
    .for("update");

  if (!commander) throw new Error("COMMANDER_NOT_FOUND");

  const progress = applyCommanderXp(
    commander.level,
    commander.experience,
    gainedXp,
  );

  await tx
    .update(kingdomCommanders)
    .set({ level: progress.level, experience: progress.experience })
    .where(eq(kingdomCommanders.id, commanderId));

  return {
    data: {
      commanderId,
      gainedXp,
      level: progress.level,
      experience: progress.experience,
    },
  };
}

async function handleSpeedupTraining(
  ctx: EffectContext,
): Promise<EffectResult> {
  const { tx, kingdomId, effect, target, quantity } = ctx;

  const queueId = target.trainingQueueId;
  if (!queueId) throw new Error("MISSING_TARGET");

  const totalSeconds = (Number(effect.durationSeconds) || 0) * quantity;

  const [queue] = await tx
    .select()
    .from(trainingQueues)
    .where(
      and(
        eq(trainingQueues.id, queueId),
        eq(trainingQueues.kingdomId, kingdomId),
      ),
    )
    .for("update");

  if (!queue) throw new Error("QUEUE_NOT_FOUND");
  if (queue.isCompleted) throw new Error("QUEUE_ALREADY_COMPLETE");

  const newFinish = new Date(
    Math.max(
      Date.now(),
      new Date(queue.finishesAt).getTime() - totalSeconds * 1000,
    ),
  );

  await tx
    .update(trainingQueues)
    .set({ finishesAt: newFinish })
    .where(eq(trainingQueues.id, queueId));

  return {
    postCommit: () => scheduleTrainingCompletion(queueId, newFinish),
    data: {
      queueId,
      secondsReduced: totalSeconds,
      finishesAt: newFinish.toISOString(),
    },
  };
}

async function handleResourceCrate(ctx: EffectContext): Promise<EffectResult> {
  const { tx, kingdomId, effect, quantity } = ctx;

  const resource = String(effect.resource);
  if (!(resource in RESOURCE_COLUMNS)) throw new Error("INVALID_RESOURCE");
  const key = resource as Resource;
  const { column } = RESOURCE_COLUMNS[key];

  const amount = (Number(effect.amount) || 0) * quantity;

  const [updated] = await tx
    .update(kingdoms)
    .set({
      [key]: sql`${column} + ${amount}`,
      updatedAt: new Date(),
    } as any)
    .where(eq(kingdoms.id, kingdomId))
    .returning();

  const result: EffectResult = {
    data: {
      resource: key,
      granted: amount,
      total: updated?.[key],
    },
  };
  if (updated) {
    result.postCommit = () =>
      roomRegistry.sendKingdomResources(
        updated.playerId,
        buildResourceSnapshot(updated),
      );
  }
  return result;
}

async function handleRandomResourceCrate(
  ctx: EffectContext,
): Promise<EffectResult> {
  const { tx, kingdomId, effect, quantity } = ctx;

  const amount = Number(effect.amount);
  if (!(amount > 0)) throw new Error("INVALID_EFFECT");

  const totals = new Map<Resource, number>();
  for (let index = 0; index < quantity; index++) {
    const resource =
      RESOURCE_KEYS[Math.floor(Math.random() * RESOURCE_KEYS.length)]!;
    totals.set(resource, (totals.get(resource) ?? 0) + amount);
  }

  const increments = Object.fromEntries(
    [...totals].map(([resource, amount]) => [
      resource,
      sql`${RESOURCE_COLUMNS[resource].column} + ${amount}`,
    ]),
  );
  const [updated] = await tx
    .update(kingdoms)
    .set({ ...increments, updatedAt: new Date() } as any)
    .where(eq(kingdoms.id, kingdomId))
    .returning();

  const result: EffectResult = {
    data: {
      granted: [...totals].map(([resource, amount]) => ({ resource, amount })),
    },
  };
  if (updated) {
    result.postCommit = () =>
      roomRegistry.sendKingdomResources(
        updated.playerId,
        buildResourceSnapshot(updated),
      );
  }
  return result;
}
