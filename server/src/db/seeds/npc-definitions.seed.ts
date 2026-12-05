import { and, eq } from "drizzle-orm";
import type { DB } from "../index.js";
import { npcDefinitions, npcDefinitionTroops, troops } from "../schema.js";
import {
  NPC_ROAM_DEFAULT_RADIUS,
  NPC_ROAM_DEFAULT_SPEED,
  NPC_STANDOFF_RADIUS,
  ROAMING_NPC_TYPES,
} from "../../config/npc.config.js";

type TroopType = "infantry" | "cavalry" | "archer" | "spearmen" | "siege";

interface NpcCompositionEntry {
  troopType: TroopType;
  count: number;
}

interface StaticNpcDefinition {
  key: string;
  name: string;
  description?: string;
  portraitKey: string;
  prefabKey: string;
  type: "barbarian_camp" | "barbarian_horde" | "warlord" | "dummy";
  classification: "normal" | "elite" | "rare" | "rare_elite" | "boss";
  level: number;
  spawnWeight: number;
  tierMin: number;
  tierMax: number;
  troops: NpcCompositionEntry[];
  lootMultiplier: number;
  standoffRadius?: number;
  invulnerable?: boolean;
  harmless?: boolean;
  roams?: boolean;
  roamRadius?: number;
  roamSpeed?: number;
}

export const TRAINING_DUMMY_KEY = "training_dummy";
const BARBARIAN_RAIDERS_KEY = "barbarian_raiders";
const BARBARIAN_SCOUT_KEY = "barbarian_scouts";
const BARBARIAN_FORAGERS_KEY = "barbarian_foragers";
const BARBARIAN_ELITE_OUTRIDERS_KEY = "barbarian_elite_outriders";
const BARBARIAN_HORDE_KEY = "barbarian_horde";
const BARBARIAN_HORDE_IRONBOUND_KEY = "barbarian_horde_ironbound";
const BARBARIAN_HORDE_BLOODMOON_KEY = "barbarian_horde_bloodmoon";
const WARLORD_KEY = "warlord";

export const STATIC_NPC_DEFINITIONS: readonly StaticNpcDefinition[] = [
  {
    key: TRAINING_DUMMY_KEY,
    name: "Training Dummy",
    description:
      "A straw effigy on a post. Hits back at nothing and never falls over.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/training_dummy",
    type: "dummy",
    classification: "normal",
    level: 1,
    spawnWeight: 0,
    tierMin: 1,
    tierMax: 1,
    troops: [{ troopType: "infantry", count: 1000 }],
    lootMultiplier: 0,
    invulnerable: true,
    harmless: true,
  },
  {
    key: BARBARIAN_SCOUT_KEY,
    name: "Scout Encampment",
    description: "A handful of barbarian scouts. Easy pickings.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_scout_camp",
    type: "barbarian_camp",
    classification: "normal",
    level: 1,
    spawnWeight: 1000,
    tierMin: 1,
    tierMax: 2,
    troops: [
      { troopType: "infantry", count: 1000 },
    ],
    lootMultiplier: 1.0,
  },
  {
    key: BARBARIAN_FORAGERS_KEY,
    name: "Forager Camp",
    description: "Barbarians stripping the land bare. Lightly guarded.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_forager_camp",
    type: "barbarian_camp",
    classification: "normal",
    level: 2,
    spawnWeight: 900,
    tierMin: 1,
    tierMax: 2,
    troops: [
      { troopType: "infantry", count: 2500 },
    ],
    lootMultiplier: 1.1,
  },
  {
    key: BARBARIAN_RAIDERS_KEY,
    name: "Raider Camp",
    description: "Hardened barbarian raiders. Travels in groups.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_raider_camp",
    type: "barbarian_camp",
    classification: "normal",
    level: 3,
    spawnWeight: 800,
    tierMin: 2,
    tierMax: 3,
    troops: [
      { troopType: "infantry", count: 5000 },
    ],
    lootMultiplier: 1.2,
  },
  {
    key: BARBARIAN_ELITE_OUTRIDERS_KEY,
    name: "Elite Outriders",
    description: "A camp led by a veteran cavalry captain.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_elite_outriders",
    type: "barbarian_camp",
    classification: "elite",
    level: 4,
    spawnWeight: 250,
    tierMin: 3,
    tierMax: 4,
    troops: [
      { troopType: "infantry", count: 8500 },
    ],
    lootMultiplier: 1.6,
  },

  {
    key: BARBARIAN_HORDE_KEY,
    name: "Marauder Horde",
    description: "A roving war band, sizable but disorganized.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_horde",
    type: "barbarian_horde",
    classification: "normal",
    level: 5,
    spawnWeight: 500,
    tierMin: 3,
    tierMax: 4,
    troops: [
      { troopType: "infantry", count: 10000 },
    ],
    lootMultiplier: 1.4,
  },
  {
    key: BARBARIAN_HORDE_IRONBOUND_KEY,
    name: "Ironbound Horde",
    description: "Heavily armored. Bring siege.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_horde_ironbound",
    type: "barbarian_horde",
    classification: "elite",
    level: 6,
    spawnWeight: 200,
    tierMin: 4,
    tierMax: 5,
    troops: [
      { troopType: "infantry", count: 10000 },
      { troopType: "cavalry", count: 200 },
      { troopType: "archer", count: 250 },
    ],
    lootMultiplier: 1.8,
  },
  {
    key: BARBARIAN_HORDE_BLOODMOON_KEY,
    name: "Bloodmoon Horde",
    description: "Rare, fearsome. Worth the risk.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/barbarian_horde_bloodmoon",
    type: "barbarian_horde",
    classification: "rare",
    level: 7,
    spawnWeight: 60,
    tierMin: 5,
    tierMax: 6,
    troops: [
      { troopType: "infantry", count: 800 },
      { troopType: "cavalry", count: 400 },
      { troopType: "archer", count: 400 },
      { troopType: "siege", count: 150 },
    ],
    lootMultiplier: 2.5,
  },

  {
    key: "warlord_grakk",
    name: "Warlord Grakk the Cleaver",
    description: "A named warlord leading a personal guard.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/warlord_grakk",
    type: "warlord",
    classification: "rare",
    level: 8,
    spawnWeight: 40,
    tierMin: 5,
    tierMax: 6,
    troops: [
      { troopType: "infantry", count: 1000 },
      { troopType: "cavalry", count: 500 },
      { troopType: "archer", count: 500 },
      { troopType: "siege", count: 200 },
    ],
    lootMultiplier: 3.0,
  },
  {
    key: "warlord_vasha",
    name: "Warlord Vasha Ironwind",
    description: "Cavalry-focused warlord. Hits like a hammer.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/warlord_vasha",
    type: "warlord",
    classification: "rare_elite",
    level: 9,
    spawnWeight: 15,
    tierMin: 5,
    tierMax: 6,
    troops: [
      { troopType: "infantry", count: 800 },
      { troopType: "cavalry", count: 1200 },
      { troopType: "archer", count: 400 },
      { troopType: "siege", count: 150 },
    ],
    lootMultiplier: 4.0,
  },
  {
    key: "warlord_khan_uthred",
    name: "Khan Uthred the Black",
    description:
      "World boss. Almost never spawns, drops legendary loot when it does.",
    portraitKey: "barbarian_1",
    prefabKey: "npcs/warlord_khan_uthred",
    type: "warlord",
    classification: "boss",
    level: 10,
    spawnWeight: 2,
    tierMin: 6,
    tierMax: 6,
    troops: [
      { troopType: "infantry", count: 2000 },
      { troopType: "cavalry", count: 1500 },
      { troopType: "archer", count: 1000 },
      { troopType: "siege", count: 500 },
    ],
    lootMultiplier: 6.0,
  },
];

export async function seedNpcDefinitions(db: DB) {
  const existing = await db
    .select({ id: npcDefinitions.id })
    .from(npcDefinitions)
    .limit(1);
  if (existing.length > 0) return;

  const definitionRows = STATIC_NPC_DEFINITIONS.map((def) => {
    const { troops: _t, ...rest } = def;
    return {
      ...rest,
      standoffRadius: def.standoffRadius ?? NPC_STANDOFF_RADIUS,
      roams: def.roams ?? ROAMING_NPC_TYPES.has(def.type),
      roamRadius: def.roamRadius ?? NPC_ROAM_DEFAULT_RADIUS,
      roamSpeed: def.roamSpeed ?? NPC_ROAM_DEFAULT_SPEED,
    };
  });

  const inserted = await db
    .insert(npcDefinitions)
    .values(definitionRows)
    .returning({ id: npcDefinitions.id, key: npcDefinitions.key });

  const troopRows = await db
    .select({ id: troops.id, type: troops.type })
    .from(troops)
    .where(and(eq(troops.faction, "orc"), eq(troops.tier, 1)));
  const troopIdByType = new Map(troopRows.map((t) => [t.type, t.id]));

  const idByKey = new Map(inserted.map((row) => [row.key, row.id]));

  const joinRows: {
    npcDefinitionId: string;
    troopId: string;
    count: number;
  }[] = [];
  for (const def of STATIC_NPC_DEFINITIONS) {
    const definitionId = idByKey.get(def.key);
    if (!definitionId) continue;
    for (const entry of def.troops) {
      if (entry.count <= 0) continue;
      const troopId = troopIdByType.get(entry.troopType);
      if (!troopId) {
        throw new Error(
          `seedNpcDefinitions: troop type "${entry.troopType}" not found ` +
            `in troops table. Did seedStaticTroops run first?`,
        );
      }
      joinRows.push({
        npcDefinitionId: definitionId,
        troopId,
        count: entry.count,
      });
    }
  }

  if (joinRows.length > 0) {
    await db.insert(npcDefinitionTroops).values(joinRows);
  }
}
