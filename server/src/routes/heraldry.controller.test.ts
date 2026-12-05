import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedHeraldryOptions } from "../db/seeds/heraldry-options.seed.js";
import { heraldryOptions } from "../db/schema.js";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom, testDb } from "../test/db.js";
import heraldryRoutes from "./heraldry.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: heraldryRoutes, prefix: "/heraldry" }]);
  await testDb.delete(heraldryOptions);
  await seedHeraldryOptions(testDb);
});

afterAll(async () => {
  await app.close();
});

describe("heraldry.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const kingdom = await createKingdom();
    auth = authHeader(app, kingdom.playerId, kingdom.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/heraldry/options" });
    expect(res.statusCode).toBe(401);
  });

  it("returns every seeded trim with its addressable key", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/heraldry/options",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);

    const options = res.json().options;
    const trims = options.filter((option: any) => option.layer === "trim");
    expect(trims).toHaveLength(5);
    expect(trims.map((option: any) => option.key)).toContain("dovetail_long");
    expect(trims[0].spriteKey).toMatch(/^art\/heraldry\/trim\//);
  });

  it("orders options by layer then sortOrder", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/heraldry/options",
      headers: auth,
    });

    const orders = res
      .json()
      .options.filter((option: any) => option.layer === "trim")
      .map((option: any) => option.sortOrder);
    expect(orders).toEqual([...orders].sort((a: number, b: number) => a - b));
  });
});
