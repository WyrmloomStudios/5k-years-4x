import { and, eq } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { items, kingdoms, marches, nodes } from "../db/schema.js";
import {
  isWildNodeData,
  rollWildYield,
  type WildNodeData,
} from "../config/wild.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import { scheduleGatherComplete } from "../schedulers/march.scheduler.js";
import { ItemService } from "./item.service.js";

export interface WildGathered {
  marchId: string;
  nodeId: string;
  itemId: string;
  itemKey: string;
  name: string;
  iconKey: string;
  rarity: string;
  quantity: number;
  remainingCharges: number;
  mapX: number;
  mapY: number;
}

type MarchRow = typeof marches.$inferSelect;

type WildOutcome =
  | { kind: "skip" }
  | { kind: "lost"; march: MarchRow }
  | {
      kind: "gathered";
      march: MarchRow;
      gathered: WildGathered;
      data: WildNodeData;
      depleted: boolean;
      nextAt: Date | null;
      playerId: string | null;
    };

export async function isWorkingWild(
  executor: Pick<DB, "select">,
  march: { status: string; targetNodeId: string | null },
): Promise<boolean> {
  if (march.status !== "gathering" || !march.targetNodeId) return false;
  const [node] = await executor
    .select({ category: nodes.category })
    .from(nodes)
    .where(eq(nodes.id, march.targetNodeId));
  return node?.category === "wild";
}

export class WildService {
  private readonly items: ItemService;

  constructor(
    private readonly db: DB,
    private readonly random: () => number = Math.random,
  ) {
    this.items = new ItemService(db);
  }

  async gather(marchId: string): Promise<void> {
    const outcome = await this.db.transaction(
      async (tx): Promise<WildOutcome> => {
        const [march] = await tx
          .select()
          .from(marches)
          .where(eq(marches.id, marchId))
          .for("update");
        if (!march || march.status !== "gathering" || !march.targetNodeId)
          return { kind: "skip" };
        if (march.gatherEndsAt && march.gatherEndsAt.getTime() > Date.now())
          return { kind: "skip" };

        const [node] = await tx
          .select()
          .from(nodes)
          .where(
            and(
              eq(nodes.id, march.targetNodeId),
              eq(nodes.occupiedByMarchId, march.id),
            ),
          )
          .for("update");
        if (!node || !isWildNodeData(node.data) || node.status !== "active") {
          await tx
            .update(marches)
            .set(idleAt())
            .where(eq(marches.id, march.id));
          return { kind: "lost", march };
        }

        const itemKey = rollWildYield(node.data.yields, this.random);
        const [item] = itemKey
          ? await tx
              .select({
                id: items.id,
                key: items.key,
                name: items.name,
                iconKey: items.iconKey,
                rarity: items.rarity,
              })
              .from(items)
              .where(eq(items.key, itemKey))
          : [];
        if (!item) throw new Error(`WILD_ITEM_MISSING: ${itemKey}`);

        await this.items.grantItem(march.attackerKingdomId, item.id, 1, tx);

        const remainingCharges = Math.max(0, node.data.remainingCharges - 1);
        const data: WildNodeData = { ...node.data, remainingCharges };
        const depleted = remainingCharges === 0;
        let nextAt: Date | null = null;

        if (depleted) {
          await tx.delete(nodes).where(eq(nodes.id, node.id));
          await tx
            .update(marches)
            .set(idleAt())
            .where(eq(marches.id, march.id));
        } else {
          const startedAt = new Date();
          nextAt = new Date(startedAt.getTime() + data.gatherSeconds * 1000);
          await tx.update(nodes).set({ data }).where(eq(nodes.id, node.id));
          await tx
            .update(marches)
            .set({ gatherStartedAt: startedAt, gatherEndsAt: nextAt })
            .where(eq(marches.id, march.id));
        }

        const [owner] = await tx
          .select({ playerId: kingdoms.playerId })
          .from(kingdoms)
          .where(eq(kingdoms.id, march.attackerKingdomId));

        return {
          kind: "gathered",
          march,
          depleted,
          nextAt,
          data,
          playerId: owner?.playerId ?? null,
          gathered: {
            marchId: march.id,
            nodeId: node.id,
            itemId: item.id,
            itemKey: item.key,
            name: item.name,
            iconKey: item.iconKey,
            rarity: item.rarity,
            quantity: 1,
            remainingCharges,
            mapX: node.mapX,
            mapY: node.mapY,
          },
        };
      },
    );

    if (outcome.kind === "skip") return;
    if (outcome.kind === "lost") {
      broadcastStanding(outcome.march);
      return;
    }

    const { gathered } = outcome;
    if (outcome.playerId) {
      roomRegistry.sendInventoryChanged(outcome.playerId);
      roomRegistry.sendWildGathered(outcome.playerId, gathered);
    }
    if (outcome.depleted) {
      roomRegistry.broadcastNodesRemoved([
        { nodeId: gathered.nodeId, category: "wild" },
      ]);
      broadcastStanding(outcome.march);
      return;
    }
    roomRegistry.broadcastNodeDataChanged(
      gathered.nodeId,
      outcome.data,
      gathered.mapX,
      gathered.mapY,
    );
    if (outcome.nextAt) scheduleGatherComplete(marchId, outcome.nextAt);
  }
}

function broadcastStanding(march: MarchRow): void {
  const now = new Date();
  roomRegistry.broadcastMarchMoved({
    id: march.id,
    attackerKingdomId: march.attackerKingdomId,
    targetKingdomId: null,
    targetNodeId: null,
    followMarchId: null,
    targetNpcId: null,
    status: "holding",
    stance: march.stance,
    formation: march.formation,
    formationPhase: march.formationPhase,
    formationPhaseEndsAt: march.formationPhaseEndsAt,
    formationFacing: march.formationFacing,
    startX: march.endX,
    startY: march.endY,
    endX: march.endX,
    endY: march.endY,
    pathPoints: null,
    standoffRadius: march.standoffRadius,
    departedAt: now,
    arrivesAt: now,
    returnsAt: null,
  });
}

function idleAt() {
  return {
    status: "holding" as const,
    targetNodeId: null,
    gatherStartedAt: null,
    gatherEndsAt: null,
    gatherRatePerHour: null,
    gatherTarget: null,
  };
}
