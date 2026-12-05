import { eq } from "drizzle-orm";
import type { DB } from "../index.js";
import { nodeDefinitions, nodeSpawnRegions } from "../schema.js";
import { CRAFTING_MATERIALS, MATERIAL_ITEMS } from "./item-seed.seed.js";
import {
  WILD_GATHER_SECONDS,
  WILD_MAX_TIER,
  WILD_MIN_TIER,
  type WildDefinitionData,
  type WildSubtype,
} from "../../config/wild.config.js";

interface StaticWildDefinition {
  key: string;
  name: string;
  description: string;
  subtype: WildSubtype;
  spawnWeight: number;
  radius: number;
  data: WildDefinitionData;
}

const ICON_KEY_BY_ITEM = new Map(
  [...CRAFTING_MATERIALS, ...MATERIAL_ITEMS].map((item) => [
    item.key,
    item.iconKey,
  ]),
);

function wild(
  subtype: WildSubtype,
  name: string,
  description: string,
  data: Pick<
    WildDefinitionData,
    "skill" | "verb" | "chargesMin" | "chargesMax" | "yields" | "requires"
  >,
  spawnWeight = 100,
  radius = 0.8,
): StaticWildDefinition {
  return {
    key: `wild_${subtype}`,
    name,
    description,
    subtype,
    spawnWeight,
    radius,
    data: {
      ...data,
      gatherSeconds: WILD_GATHER_SECONDS,
      yields: data.yields.map((entry) => ({
        ...entry,
        iconKey: ICON_KEY_BY_ITEM.get(entry.itemKey) ?? "",
      })),
    },
  };
}

export const STATIC_WILD_DEFINITIONS: readonly StaticWildDefinition[] = [
  wild("copper_rock", "Copper Rock", "A boulder threaded with green copper.", {
    requires: { building: "mine", level: 1 },
    skill: "mining",
    verb: "Mine",
    chargesMin: 3,
    chargesMax: 6,
    yields: [{ itemKey: "rough_copper_ore", weight: 1 }],
  }),
  wild("tin_rock", "Tin Rock", "Grey rock with a dull tin shine.", {
    requires: { building: "mine", level: 1 },
    skill: "mining",
    verb: "Mine",
    chargesMin: 3,
    chargesMax: 6,
    yields: [{ itemKey: "rough_tin_ore", weight: 1 }],
  }),
  wild("coal_seam", "Coal Seam", "A black band of coal in an exposed bank.", {
    requires: { building: "mine", level: 3 },
    skill: "mining",
    verb: "Mine",
    chargesMin: 3,
    chargesMax: 5,
    yields: [{ itemKey: "coal", weight: 1 }],
  }),
  wild(
    "fallen_timber",
    "Fallen Timber",
    "A storm-felled tree, ready for the axe.",
    {
      requires: { building: "lumber_mill", level: 1 },
      skill: "woodcutting",
      verb: "Chop",
      chargesMin: 4,
      chargesMax: 7,
      yields: [{ itemKey: "rough_logs", weight: 1 }],
    },
  ),
  wild("ash_tree", "Ash Tree", "A tall ash with straight, springy limbs.", {
    requires: { building: "lumber_mill", level: 3 },
    skill: "woodcutting",
    verb: "Chop",
    chargesMin: 3,
    chargesMax: 5,
    yields: [
      { itemKey: "ash_logs", weight: 3 },
      { itemKey: "rough_logs", weight: 1 },
    ],
  }),
  wild("flax_patch", "Flax Patch", "Blue-flowered flax growing wild.", {
    requires: { building: "farm", level: 1 },
    skill: "foraging",
    verb: "Pick",
    chargesMin: 5,
    chargesMax: 8,
    yields: [{ itemKey: "flax", weight: 1 }],
  }),
  wild("game_trail", "Game Trail", "Tracks and droppings lead into brush.", {
    requires: { building: "farm", level: 2 },
    skill: "hunting",
    verb: "Hunt",
    chargesMin: 3,
    chargesMax: 5,
    yields: [
      { itemKey: "scrap_leather", weight: 4 },
      { itemKey: "feathers", weight: 3 },
      { itemKey: "hide_salvaged", weight: 1 },
    ],
  }),
  wild(
    "abandoned_camp",
    "Abandoned Camp",
    "Cold ashes and torn tents. Someone left in a hurry.",
    {
      requires: null,
      skill: "scavenging",
      verb: "Scavenge",
      chargesMin: 3,
      chargesMax: 6,
      yields: [
        { itemKey: "scrap_cloth", weight: 3 },
        { itemKey: "scrap_linen", weight: 2 },
        { itemKey: "scrap_leather", weight: 1 },
      ],
    },
  ),
];

export const STATIC_WILD_SPAWN_REGIONS = [
  {
    name: "World Wilds",
    minX: 0,
    minY: 0,
    maxX: 1000,
    maxY: 1000,
    targetDensity: 2000,
    tierMin: WILD_MIN_TIER,
    tierMax: WILD_MAX_TIER,
  },
] as const;

export async function seedWildNodes(db: DB) {
  await db
    .insert(nodeDefinitions)
    .values(
      STATIC_WILD_DEFINITIONS.map((definition) => ({
        key: definition.key,
        name: definition.name,
        description: definition.description,
        modelKey: `wild_nodes/${definition.subtype}`,
        category: "wild" as const,
        subtype: definition.subtype,
        spawnWeight: definition.spawnWeight,
        tierMin: WILD_MIN_TIER,
        tierMax: WILD_MAX_TIER,
        radius: definition.radius,
        data: definition.data,
      })),
    )
    .onConflictDoNothing({ target: nodeDefinitions.key });

  const existing = await db
    .select({ id: nodeSpawnRegions.id })
    .from(nodeSpawnRegions)
    .where(eq(nodeSpawnRegions.category, "wild"))
    .limit(1);
  if (existing.length > 0) return;
  await db.insert(nodeSpawnRegions).values(
    STATIC_WILD_SPAWN_REGIONS.map((region) => ({
      ...region,
      category: "wild" as const,
    })),
  );
}
