import { and, eq } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { nodes } from "../db/schema.js";
import {
  RESOURCE_NODE_MAX_TIER,
  RESOURCE_NODE_MIN_TIER,
  type ResourceNodeData,
  type ResourceNodeSubtype,
  type ResourceNodeTier,
} from "../config/resource-node.config.js";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface LockedHarvest {
  taken: number;
  tier: ResourceNodeTier;
  subtype: ResourceNodeSubtype;
}

export async function harvestLocked(
  tx: Tx,
  nodeId: string,
  amount: number,
): Promise<LockedHarvest | null> {
  if (amount <= 0) return null;
  const [node] = await tx
    .select({
      data: nodes.data,
      status: nodes.status,
      version: nodes.version,
      tier: nodes.tier,
      subtype: nodes.subtype,
    })
    .from(nodes)
    .where(and(eq(nodes.id, nodeId), eq(nodes.category, "resource")))
    .for("update");
  if (!node || node.status !== "active") return null;
  const tier = Math.min(
    RESOURCE_NODE_MAX_TIER,
    Math.max(RESOURCE_NODE_MIN_TIER, Math.round(node.tier)),
  ) as ResourceNodeTier;
  const subtype = node.subtype as ResourceNodeSubtype;

  const data = node.data as ResourceNodeData;
  const taken = Math.max(
    0,
    Math.min(Math.floor(amount), Math.floor(data.remainingAmount)),
  );
  if (taken <= 0) return null;
  const remaining = data.remainingAmount - taken;
  const depleted = remaining <= 0;
  await tx
    .update(nodes)
    .set({
      data: { ...data, remainingAmount: remaining },
      version: node.version + 1,
      status: depleted ? "depleted" : "active",
      depletedAt: depleted ? new Date() : null,
    })
    .where(eq(nodes.id, nodeId));
  return { taken, tier, subtype };
}

export interface HarvestResult {
  gathered: number;
  remaining: number;
  depleted: boolean;
  resourceKey: string;
}

export class ResourceNodeService {
  constructor(private readonly db: DB) {}

  async harvest(nodeId: string, amount: number): Promise<HarvestResult | null> {
    if (amount <= 0) return null;

    const node = await this.db.query.nodes.findFirst({
      where: (n, { and, eq }) =>
        and(
          eq(n.id, nodeId),
          eq(n.category, "resource"),
          eq(n.status, "active"),
        ),
      columns: { version: true, data: true },
    });
    if (!node) return null;

    const data = node.data as ResourceNodeData;
    if (data.remainingAmount <= 0) return null;

    const gathered = Math.min(amount, data.remainingAmount);
    const remaining = data.remainingAmount - gathered;
    const depleted = remaining <= 0;
    const now = new Date();

    const [updated] = await this.db
      .update(nodes)
      .set({
        data: { ...data, remainingAmount: remaining },
        version: node.version + 1,
        status: depleted ? "depleted" : "active",
        depletedAt: depleted ? now : null,
      })
      .where(and(eq(nodes.id, nodeId), eq(nodes.version, node.version)))
      .returning({ id: nodes.id });

    if (!updated) return null;

    return { gathered, remaining, depleted, resourceKey: data.resourceKey };
  }
}
