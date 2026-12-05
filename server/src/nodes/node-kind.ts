import type { nodeCategoryEnum, nodeDefinitions } from "../db/schema.js";

export type NodeCategory = (typeof nodeCategoryEnum.enumValues)[number];

export type NodeDefinitionRow = typeof nodeDefinitions.$inferSelect;

export const NODE_VIEWPORT_MAX_WIDTH = 100;
export const NODE_VIEWPORT_MAX_HEIGHT = 100;

export interface SpawnedNodePayload {
  radius: number;
  data: Record<string, unknown>;
}

export interface NodeKind {
  category: NodeCategory;

  minSpacing: number;
  kingdomSafeRadius: number;

  lifespanMs: number | null;

  rollSubtype(tier: number): string;

  buildSpawn(definition: NodeDefinitionRow, tier: number): SpawnedNodePayload;
}
