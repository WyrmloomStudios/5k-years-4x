import { asc } from "drizzle-orm";
import type { DB } from "../db/index.js";
import { heraldryLayerEnum, heraldryOptions } from "../db/schema.js";

export type HeraldryLayer = (typeof heraldryLayerEnum.enumValues)[number];

export interface HeraldryOption {
  key: string;
  name: string;
  layer: HeraldryLayer;
  spriteKey: string;
  sortOrder: number;
}

export class HeraldryService {
  constructor(private readonly db: DB) {}

  async getOptions(): Promise<HeraldryOption[]> {
    return this.db
      .select({
        key: heraldryOptions.key,
        name: heraldryOptions.name,
        layer: heraldryOptions.layer,
        spriteKey: heraldryOptions.spriteKey,
        sortOrder: heraldryOptions.sortOrder,
      })
      .from(heraldryOptions)
      .orderBy(asc(heraldryOptions.layer), asc(heraldryOptions.sortOrder));
  }
}
