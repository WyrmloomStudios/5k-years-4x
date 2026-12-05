import { afterAll, beforeEach } from "vitest";
import { DAMAGE_VARIANCE } from "../config/battle.config.js";
import { closeTestDb, truncateAll } from "./db.js";

DAMAGE_VARIANCE.swing = 0;
DAMAGE_VARIANCE.skill = 0;

beforeEach(async () => {
  await truncateAll();
});

afterAll(async () => {
  await closeTestDb();
});
