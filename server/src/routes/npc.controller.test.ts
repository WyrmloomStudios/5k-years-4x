import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import npcRoutes from "./npc.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: npcRoutes, prefix: "/npcs" }]);
});

afterAll(async () => {
  await app.close();
});

describe("npc.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/npcs?minX=0&minY=0&maxX=10&maxY=10",
    });
    expect(res.statusCode).toBe(401);
  });

  it("returns npcs within a small viewport", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/npcs?minX=0&minY=0&maxX=10&maxY=10",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().npcs)).toBe(true);
  });

  it("400 when max is below min", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/npcs?minX=10&minY=10&maxX=0&maxY=0",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an oversized viewport", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/npcs?minX=0&minY=0&maxX=99999999&maxY=99999999",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });
});
