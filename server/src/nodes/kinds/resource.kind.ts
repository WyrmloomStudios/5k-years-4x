import { randomInt } from "node:crypto";
import type { NodeKind } from "../node-kind.js";
import {
  TIER_MULTIPLIER,
  NODE_RESOURCE,
  RESOURCE_NODE_KINGDOM_SAFE_RADIUS,
  RESOURCE_NODE_LIFESPAN_MS,
  RESOURCE_NODE_MIN_SPACING,
  TIER_TYPE_POOL,
  type ResourceDefinitionData,
  type ResourceNodeData,
  type ResourceNodeSubtype,
  type ResourceNodeTier,
} from "../../config/resource-node.config.js";

export const resourceNodeKind: NodeKind = {
  category: "resource",
  minSpacing: RESOURCE_NODE_MIN_SPACING,
  kingdomSafeRadius: RESOURCE_NODE_KINGDOM_SAFE_RADIUS,
  lifespanMs: RESOURCE_NODE_LIFESPAN_MS,

  rollSubtype(tier) {
    const pool = TIER_TYPE_POOL[tier as ResourceNodeTier];
    return pool[randomInt(0, pool.length)]!;
  },

  buildSpawn(definition, tier) {
    const mult = TIER_MULTIPLIER[tier as ResourceNodeTier];
    const base = definition.data as ResourceDefinitionData;
    const subtype = definition.subtype as ResourceNodeSubtype;

    const totalAmount = Math.round(base.baseAmount * mult);
    const gatherRate = Math.round(base.gatherRate * mult);

    const data: ResourceNodeData = {
      resourceKey: NODE_RESOURCE[subtype],
      totalAmount,
      remainingAmount: totalAmount,
      gatherRate,
    };

    return { radius: definition.radius, data };
  },
};
