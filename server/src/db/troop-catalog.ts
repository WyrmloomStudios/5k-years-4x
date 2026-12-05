import { eq } from "drizzle-orm";
import type { DB } from "./index.js";
import { troops, troopStats } from "./schema.js";

export interface TroopCatalogEntry {
  troopId: string;
  name: string;
  faction: "orc" | "human" | "dwarf";
  type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
  tier: number;
  iconKey: string;
  fullImageKey: string;
  health: number;
  attack: number;
  defense: number;
  attackRange: number;
  load: number;
  speed: number;
  power: number;
  hitChance: number;
  evasionChance: number;
  blockChance: number;
  critChance: number;
  critDamage: number;
}

type DbExecutor = Pick<DB, "select">;

let catalogByTroopId: Map<string, TroopCatalogEntry> | null = null;

async function loadCatalog(
  db: DbExecutor,
): Promise<Map<string, TroopCatalogEntry>> {
  const rows = await db
    .select({
      troopId: troops.id,
      name: troops.name,
      faction: troops.faction,
      type: troops.type,
      tier: troops.tier,
      iconKey: troops.iconKey,
      fullImageKey: troops.fullImageKey,
      health: troopStats.health,
      attack: troopStats.attack,
      defense: troopStats.defense,
      attackRange: troopStats.attackRange,
      load: troopStats.load,
      speed: troopStats.speed,
      power: troopStats.power,
      hitChance: troopStats.hitChance,
      evasionChance: troopStats.evasionChance,
      blockChance: troopStats.blockChance,
      critChance: troopStats.critChance,
      critDamage: troopStats.critDamage,
    })
    .from(troops)
    .innerJoin(troopStats, eq(troops.troopStatsId, troopStats.id));

  return new Map(rows.map((row) => [row.troopId, row]));
}

export async function getTroopCatalog(
  db: DbExecutor,
): Promise<Map<string, TroopCatalogEntry>> {
  if (!catalogByTroopId) {
    catalogByTroopId = await loadCatalog(db);
  }
  return catalogByTroopId;
}

export async function requireTroopEntries(
  db: DbExecutor,
  troopIds: readonly string[],
): Promise<Map<string, TroopCatalogEntry>> {
  let catalog = await getTroopCatalog(db);

  if (troopIds.some((troopId) => !catalog.has(troopId))) {
    catalogByTroopId = await loadCatalog(db);
    catalog = catalogByTroopId;

    const stillMissing = troopIds.filter((troopId) => !catalog.has(troopId));
    if (stillMissing.length > 0) {
      throw new Error(
        `[TroopCatalog] unknown troopId(s) after refresh: ${stillMissing.join(", ")}`,
      );
    }
  }

  return catalog;
}

export async function requireTroopEntry(
  db: DbExecutor,
  troopId: string,
): Promise<TroopCatalogEntry> {
  const catalog = await requireTroopEntries(db, [troopId]);
  return catalog.get(troopId)!;
}

export async function warmTroopCatalog(db: DbExecutor): Promise<void> {
  const catalog = await getTroopCatalog(db);
  console.log(`[TroopCatalog] warmed with ${catalog.size} troop entries`);
}

export function resetTroopCatalog(): void {
  catalogByTroopId = null;
}
