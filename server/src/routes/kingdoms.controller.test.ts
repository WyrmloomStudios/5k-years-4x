import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import kingdomsRoutes from "./kingdoms.controller.js";

let app: FastifyInstance;

const BOUNDS = "minX=0&minY=0&maxX=100&maxY=100";

beforeAll(async () => {
  app = await buildTestApp([{ plugin: kingdomsRoutes, prefix: "/kingdoms" }]);
});

afterAll(async () => {
  await app.close();
});

describe("kingdoms.controller", () => {
  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: `/kingdoms?${BOUNDS}` });
    expect(res.statusCode).toBe(401);
  });

  it("400 without viewport bounds", async () => {
    const k = await createKingdom();
    const res = await app.inject({
      method: "GET",
      url: "/kingdoms",
      headers: authHeader(app, k.playerId, k.id),
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 when the requested viewport is too large", async () => {
    const k = await createKingdom();
    const res = await app.inject({
      method: "GET",
      url: "/kingdoms?minX=0&minY=0&maxX=5000&maxY=5000",
      headers: authHeader(app, k.playerId, k.id),
    });
    expect(res.statusCode).toBe(400);
  });

  it("lists kingdoms inside the viewport", async () => {
    const k = await createKingdom(undefined, { mapX: 10, mapY: 10 });
    const res = await app.inject({
      method: "GET",
      url: `/kingdoms?${BOUNDS}`,
      headers: authHeader(app, k.playerId, k.id),
    });
    expect(res.statusCode).toBe(200);
    expect(
      res.json().kingdoms.some((row: { id: string }) => row.id === k.id),
    ).toBe(true);
  });

  it("omits kingdoms outside the viewport", async () => {
    const viewer = await createKingdom(undefined, { mapX: 5, mapY: 5 });
    const faraway = await createKingdom(undefined, { mapX: 900, mapY: 900 });
    const res = await app.inject({
      method: "GET",
      url: `/kingdoms?${BOUNDS}`,
      headers: authHeader(app, viewer.playerId, viewer.id),
    });
    expect(res.statusCode).toBe(200);
    const ids = res.json().kingdoms.map((row: { id: string }) => row.id);
    expect(ids).toContain(viewer.id);
    expect(ids).not.toContain(faraway.id);
  });

  it("always includes the caller's own kingdom, even far outside the viewport", async () => {
    const mine = await createKingdom(undefined, { mapX: 900, mapY: 900 });
    const res = await app.inject({
      method: "GET",
      url: `/kingdoms?${BOUNDS}`,
      headers: authHeader(app, mine.playerId, mine.id),
    });
    expect(res.statusCode).toBe(200);
    const ids = res.json().kingdoms.map((row: { id: string }) => row.id);
    expect(ids).toContain(mine.id);
  });
});
