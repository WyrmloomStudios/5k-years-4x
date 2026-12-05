import { randomInt } from "node:crypto";
import type { NodeKind } from "../node-kind.js";
import {
  WILD_LIFESPAN_MS,
  WILD_MIN_SPACING,
  WILD_TIER_EXTRA_CHARGES,
  WILD_TIER_POOL,
  type WildDefinitionData,
  type WildNodeData,
  type WildTier,
} from "../../config/wild.config.js";
import { RESOURCE_NODE_KINGDOM_SAFE_RADIUS } from "../../config/resource-node.config.js";
import { buildingLabel } from "../../config/production.config.js";

export const wildNodeKind: NodeKind = {
  category: "wild",
  minSpacing: WILD_MIN_SPACING,
  kingdomSafeRadius: RESOURCE_NODE_KINGDOM_SAFE_RADIUS,
  lifespanMs: WILD_LIFESPAN_MS,

  rollSubtype(tier) {
    const pool = WILD_TIER_POOL[tier as WildTier];
    return pool[randomInt(0, pool.length)]!;
  },

  buildSpawn(definition, tier) {
    const base = definition.data as WildDefinitionData;
    const charges =
      randomInt(base.chargesMin, base.chargesMax + 1) +
      WILD_TIER_EXTRA_CHARGES[tier as WildTier];
    const data: WildNodeData = {
      skill: base.skill,
      verb: base.verb,
      gatherSeconds: base.gatherSeconds,
      charges,
      remainingCharges: charges,
      yields: base.yields,
      requires: base.requires
        ? { ...base.requires, label: buildingLabel(base.requires.building) }
        : null,
    };
    return { radius: definition.radius, data };
  },
};
