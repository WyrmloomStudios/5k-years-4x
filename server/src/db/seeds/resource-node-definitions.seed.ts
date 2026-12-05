import { eq } from "drizzle-orm";
import type { DB } from "../index.js";
import { nodeDefinitions } from "../schema.js";
import {
  BASE_NODE_RADIUS,
  type ResourceNodeSubtype,
} from "../../config/resource-node.config.js";

interface StaticResourceNodeDefinition {
  key: string;
  name: string;
  description?: string;
  modelKey: string;
  subtype: ResourceNodeSubtype;
  baseAmount: number;
  gatherRate: number;
  spawnWeight: number;
  tierMin: number;
  tierMax: number;
  radius?: number;
}

export const STATIC_RESOURCE_NODE_DEFINITIONS: readonly StaticResourceNodeDefinition[] =
  [
    {
      key: "farmland_basic",
      name: "Farmland",
      description: "Fertile land yielding food to whoever works it.",
      modelKey: "resource_nodes/farmland",
      subtype: "farmland",
      baseAmount: 50000,
      gatherRate: 1200,
      spawnWeight: 100,
      tierMin: 1,
      tierMax: 6,
    },
    {
      key: "lumber_camp_basic",
      name: "Woodland",
      description: "A stand of timber ripe for felling.",
      modelKey: "resource_nodes/lumber_camp",
      subtype: "lumber_camp",
      baseAmount: 50000,
      gatherRate: 1200,
      spawnWeight: 100,
      tierMin: 1,
      tierMax: 6,
    },
    {
      key: "quarry_basic",
      name: "Stone Quarry",
      description: "Exposed rock face, good for cutting stone.",
      modelKey: "resource_nodes/quarry",
      subtype: "quarry",
      baseAmount: 35000,
      gatherRate: 900,
      spawnWeight: 80,
      tierMin: 1,
      tierMax: 6,
    },
    {
      key: "iron_vein_basic",
      name: "Iron Vein",
      description: "A seam of iron ore threading the rock.",
      modelKey: "resource_nodes/iron_vein",
      subtype: "iron_vein",
      baseAmount: 25000,
      gatherRate: 700,
      spawnWeight: 70,
      tierMin: 1,
      tierMax: 6,
    },
    {
      key: "gold_deposit_basic",
      name: "Gold Deposit",
      description: "A rare glint of gold. Contested wherever it appears.",
      modelKey: "resource_nodes/gold_deposit",
      subtype: "gold_deposit",
      baseAmount: 6000,
      gatherRate: 200,
      spawnWeight: 25,
      tierMin: 3,
      tierMax: 6,
    },
  ];

export async function seedResourceNodeDefinitions(db: DB) {
  const existing = await db
    .select({ id: nodeDefinitions.id })
    .from(nodeDefinitions)
    .where(eq(nodeDefinitions.category, "resource"))
    .limit(1);
  if (existing.length > 0) return;

  const rows = STATIC_RESOURCE_NODE_DEFINITIONS.map((def) => ({
    key: def.key,
    name: def.name,
    description: def.description,
    modelKey: def.modelKey,
    category: "resource" as const,
    subtype: def.subtype,
    spawnWeight: def.spawnWeight,
    tierMin: def.tierMin,
    tierMax: def.tierMax,
    radius: def.radius ?? BASE_NODE_RADIUS[def.subtype],
    data: { baseAmount: def.baseAmount, gatherRate: def.gatherRate },
  }));

  await db.insert(nodeDefinitions).values(rows);
}
