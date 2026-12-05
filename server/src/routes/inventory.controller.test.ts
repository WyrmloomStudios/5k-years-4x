import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import inventoryRoutes from "./inventory.controller.js";
import { MAX_USE_QUANTITY } from "../services/item.service.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: inventoryRoutes, prefix: "/inventory" }]);
});

afterAll(async () => {
  await app.close();
});

describe("inventory.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/inventory" });
    expect(res.statusCode).toBe(401);
  });

  it("returns an empty inventory for a new kingdom", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/inventory",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().inventory).toEqual([]);
  });

  it("400 on a zero use quantity", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/inventory/use",
      headers: auth,
      payload: { itemId: randomUUID(), quantity: 0 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an over-cap use quantity", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/inventory/use",
      headers: auth,
      payload: { itemId: randomUUID(), quantity: MAX_USE_QUANTITY + 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on a non-uuid item id", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/inventory/use",
      headers: auth,
      payload: { itemId: "not-a-uuid", quantity: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("404 when using an item that doesn't exist", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/inventory/use",
      headers: auth,
      payload: { itemId: randomUUID(), quantity: 1 },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("ITEM_NOT_FOUND");
  });

  it("404 on detail for an unowned item", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/inventory/${randomUUID()}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(404);
  });
});
