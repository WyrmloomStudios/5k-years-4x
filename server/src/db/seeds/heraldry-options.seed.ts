import type { DB } from "../index.js";
import { heraldryOptions, heraldryLayerEnum } from "../schema.js";

type HeraldryLayer = (typeof heraldryLayerEnum.enumValues)[number];

interface StaticHeraldryOption {
  key: string;
  name: string;
  layer: HeraldryLayer;
  spriteKey: string;
}

export const STATIC_HERALDRY_OPTIONS: readonly StaticHeraldryOption[] = [
  {
    key: "dovetail_long",
    name: "Long Dovetail",
    layer: "trim",
    spriteKey: "art/heraldry/trim/dovetail_long",
  },
  {
    key: "dovetail_short",
    name: "Short Dovetail",
    layer: "trim",
    spriteKey: "art/heraldry/trim/dovetail_short",
  },
  {
    key: "feather_thick_high",
    name: "High Feather",
    layer: "trim",
    spriteKey: "art/heraldry/trim/feather_thick_high",
  },
  {
    key: "feather_thick_low",
    name: "Low Feather",
    layer: "trim",
    spriteKey: "art/heraldry/trim/feather_thick_low",
  },
  {
    key: "vertical_banner",
    name: "Vertical Banner",
    layer: "trim",
    spriteKey: "art/heraldry/trim/vertical_banner",
  },
];

export async function seedHeraldryOptions(db: DB) {
  const existing = await db
    .select({ id: heraldryOptions.id })
    .from(heraldryOptions)
    .limit(1);
  if (existing.length > 0) return;

  const rows = STATIC_HERALDRY_OPTIONS.map((option, index) => ({
    key: option.key,
    name: option.name,
    layer: option.layer,
    spriteKey: option.spriteKey,
    sortOrder: index,
  }));

  await db.insert(heraldryOptions).values(rows);
}
