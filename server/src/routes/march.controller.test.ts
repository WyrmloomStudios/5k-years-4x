import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import marchRoutes from "./march.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: marchRoutes, prefix: "/marches" }]);
});

afterAll(async () => {
  await app.close();
});

describe("march.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/marches" });
    expect(res.statusCode).toBe(401);
  });

  it("400 when more than one target is provided", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/marches/send",
      headers: auth,
      payload: {
        endX: 1,
        endY: 1,
        commanderId: randomUUID(),
        targetKingdomId: randomUUID(),
        targetNpcId: randomUUID(),
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 when no commander is provided", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/marches/send",
      headers: auth,
      payload: { endX: 1, endY: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an unknown emote", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/marches/${randomUUID()}/emote`,
      headers: auth,
      payload: { emote: "dance" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("404 when emoting from a march that doesn't exist", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/marches/${randomUUID()}/emote`,
      headers: auth,
      payload: { emote: "hello" },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("MARCH_NOT_FOUND");
  });

  it("404 when recalling a march that doesn't exist", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/marches/${randomUUID()}/recall`,
      headers: auth,
    });
    expect(res.statusCode).toBe(404);
  });

  it("400 on a non-uuid march id", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/marches/not-a-uuid/recall",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });
});
