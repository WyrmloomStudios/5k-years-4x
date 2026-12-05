import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import adminRoutes from "./admin.controller.js";

process.env.ADMIN_SECRET = "test-admin-secret";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: adminRoutes, prefix: "/admin" }]);
});

afterAll(async () => {
  await app.close();
});

describe("admin.controller gating", () => {
  let kingdomId: string;
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    kingdomId = k.id;
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/kingdoms/maxout",
      payload: { kingdomId },
    });
    expect(res.statusCode).toBe(401);
  });

  it("a player can't max out resources without the admin secret", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/kingdoms/maxout",
      headers: auth,
      payload: { kingdomId },
    });
    expect(res.statusCode).toBe(403);
  });

  it("a player can't top up resources without the admin secret", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/kingdoms/topup",
      headers: auth,
      payload: { kingdomId, gold: 999999 },
    });
    expect(res.statusCode).toBe(403);
  });

  it("a player can't grant items without the admin secret", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/items/grant",
      headers: auth,
      payload: { kingdomName: "x", itemKey: "y", quantity: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it("a player can't top up troops without the admin secret", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/troops/topup",
      headers: auth,
      payload: { kingdomId },
    });
    expect(res.statusCode).toBe(403);
  });

  it("stays closed when ADMIN_SECRET is unset", async () => {
    const saved = process.env.ADMIN_SECRET;
    delete process.env.ADMIN_SECRET;
    try {
      const res = await app.inject({
        method: "POST",
        url: "/admin/kingdoms/topup",
        headers: auth,
        payload: { kingdomId, gold: 1 },
      });
      expect(res.statusCode).toBe(403);
    } finally {
      process.env.ADMIN_SECRET = saved;
    }
  });

  it("the admin secret opens the gate (then validates the body)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/kingdoms/topup",
      headers: { ...auth, "x-admin-secret": "test-admin-secret" },
      payload: { gold: 1 },
    });
    expect(res.statusCode).toBe(400);
  });
});
