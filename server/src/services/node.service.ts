import { eq } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { nodeSpawnRegions } from "../db/schema.js";
import type { NodeCategory } from "../nodes/node-kind.js";

export interface ViewportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NodeWire {
  id: string;
  category: string;
  subtype: string;
  tier: number;
  status: string;
  mapX: number;
  mapY: number;
  radius: number;
  data: Record<string, unknown>;
  occupiedByMarchId: string | null;
  occupantKingdomId: string | null;
  occupantKingdomName: string | null;
  occupantPlayerName: string | null;
  name: string;
  description: string | null;
  modelKey: string;
}

export class NodeService {
  constructor(private readonly db: DB) {}

  async getNodesInBounds(
    bounds: ViewportBounds,
    category?: NodeCategory,
  ): Promise<NodeWire[]> {
    const rows = await this.db.query.nodes.findMany({
      where: (node, { and, between, eq }) =>
        and(
          between(node.mapX, bounds.minX, bounds.maxX),
          between(node.mapY, bounds.minY, bounds.maxY),
          eq(node.status, "active"),
          category ? eq(node.category, category) : undefined,
        ),
      with: {
        definition: true,
        occupiedByMarch: {
          columns: { attackerKingdomId: true },
          with: {
            attackerKingdom: {
              columns: { name: true },
              with: { player: { columns: { username: true } } },
            },
          },
        },
      },
    });

    return rows.map((node) => ({
      id: node.id,
      category: node.category,
      subtype: node.subtype,
      tier: node.tier,
      status: node.status,
      mapX: node.mapX,
      mapY: node.mapY,
      radius: node.radius,
      data: node.data,
      occupiedByMarchId: node.occupiedByMarchId,
      occupantKingdomId: node.occupiedByMarch?.attackerKingdomId ?? null,
      occupantKingdomName: node.occupiedByMarch?.attackerKingdom?.name ?? null,
      occupantPlayerName:
        node.occupiedByMarch?.attackerKingdom?.player?.username ?? null,
      name: node.definition?.name ?? "",
      description: node.definition?.description ?? null,
      modelKey: node.definition?.modelKey ?? "",
    }));
  }

  async getSpawnRegions(category?: NodeCategory) {
    return this.db
      .select({
        id: nodeSpawnRegions.id,
        name: nodeSpawnRegions.name,
        category: nodeSpawnRegions.category,
        minX: nodeSpawnRegions.minX,
        minY: nodeSpawnRegions.minY,
        maxX: nodeSpawnRegions.maxX,
        maxY: nodeSpawnRegions.maxY,
        targetDensity: nodeSpawnRegions.targetDensity,
        tierMin: nodeSpawnRegions.tierMin,
        tierMax: nodeSpawnRegions.tierMax,
      })
      .from(nodeSpawnRegions)
      .where(category ? eq(nodeSpawnRegions.category, category) : undefined);
  }
}
