import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import buildingRoutes from "./building.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: buildingRoutes, prefix: "/buildings" }]);
});

afterAll(async () => {
  await app.close();
});

describe("building.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/buildings" });
    expect(res.statusCode).toBe(401);
  });

  it("returns no buildings for a new kingdom", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/buildings",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it("400 on an invalid building type", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/buildings/construct",
      headers: auth,
      payload: { type: "deathstar", x: 0, z: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an out-of-range rotation step", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/buildings/construct",
      headers: auth,
      payload: { type: "farm", x: 0, z: 0, rotationStep: 4 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on a non-numeric coordinate", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/buildings/construct",
      headers: auth,
      payload: { type: "farm", x: "over-there", z: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("404 when upgrading a building that doesn't exist", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/buildings/upgrade",
      headers: auth,
      payload: { buildingId: randomUUID() },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("BUILDING_NOT_FOUND");
  });
});
