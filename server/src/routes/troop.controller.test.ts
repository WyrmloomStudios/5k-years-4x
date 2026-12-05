import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import troopRoutes from "./troop.controller.js";

const RICH = {
  food: 1000000,
  wood: 1000000,
  stone: 1000000,
  gold: 1000000,
};

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: troopRoutes, prefix: "/troops" }]);
});

afterAll(async () => {
  await app.close();
});

describe("troop.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/troops" });
    expect(res.statusCode).toBe(401);
  });

  it("400 on a zero count", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/troops/train",
      headers: auth,
      payload: { troopType: "infantry", count: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an absurd count", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/troops/train",
      headers: auth,
      payload: { troopType: "infantry", count: 1000000 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an unknown troop type", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/troops/train",
      headers: auth,
      payload: { troopType: "dragon", count: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("402 when the kingdom can't afford the troops", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/troops/train",
      headers: auth,
      payload: { troopType: "infantry", count: 100 },
    });
    expect(res.statusCode).toBe(402);
  });

  it("201 when a rich kingdom trains", async () => {
    const k = await createKingdom(undefined, RICH);
    const res = await app.inject({
      method: "POST",
      url: "/troops/train",
      headers: authHeader(app, k.playerId, k.id),
      payload: { troopType: "infantry", count: 1 },
    });
    expect(res.statusCode).toBe(201);
  });
});
