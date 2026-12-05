import type { DB } from "../db/index.js";
import { npcSpawnRegions } from "../db/schema.js";
import { getEngagedKingdomIdsFor } from "./battle.service.js";

export interface ViewportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface NpcTroopWire {
  troopId: string;
  type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
  name: string;
  count: number;
  power: number;
}

export class NpcService {
  constructor(private readonly db: DB) {}

  async getNpcsInBounds(bounds: ViewportBounds) {
    const rows = await this.db.query.npcs.findMany({
      where: (n, { and, between, ne }) =>
        and(
          between(n.mapX, bounds.minX, bounds.maxX),
          between(n.mapY, bounds.minY, bounds.maxY),
          ne(n.status, "defeated"),
        ),
      with: {
        definition: {
          with: {
            troops: {
              with: {
                troop: { with: { stats: true } },
              },
            },
          },
        },
      },
    });

    return rows.map((n) => ({
      id: n.id,
      type: n.type,
      tier: n.tier,
      status: n.status,
      mapX: n.mapX,
      mapY: n.mapY,
      standoffRadius: n.standoffRadius,
      name: n.definition?.name ?? "",
      description: n.definition?.description ?? null,
      classification: n.definition?.classification ?? "normal",
      level: n.definition?.level ?? 1,
      portraitKey: n.definition?.portraitKey ?? "",
      prefabKey: n.definition?.prefabKey ?? "",
      troops: buildTroopWire(n),
      engagedKingdomIds: getEngagedKingdomIdsFor(n.id),
    }));
  }

  async getAllSpawnRegions() {
    return this.db
      .select({
        id: npcSpawnRegions.id,
        name: npcSpawnRegions.name,
        minX: npcSpawnRegions.minX,
        minY: npcSpawnRegions.minY,
        maxX: npcSpawnRegions.maxX,
        maxY: npcSpawnRegions.maxY,
        targetDensity: npcSpawnRegions.targetDensity,
        tierMin: npcSpawnRegions.tierMin,
        tierMax: npcSpawnRegions.tierMax,
      })
      .from(npcSpawnRegions);
  }
}

function buildTroopWire(n: {
  definition: {
    troops: {
      count: number;
      troop: {
        id: string;
        type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
        name: string;
        stats: { power: number } | null;
      };
    }[];
  } | null;
}): NpcTroopWire[] {
  if (!n.definition) return [];
  const out: NpcTroopWire[] = [];
  for (const definitionTroop of n.definition.troops) {
    if (!definitionTroop.troop.stats) continue;
    out.push({
      troopId: definitionTroop.troop.id,
      type: definitionTroop.troop.type,
      name: definitionTroop.troop.name,
      count: definitionTroop.count,
      power: definitionTroop.troop.stats.power,
    });
  }
  return out;
}
