import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { createPlayer } from "../test/db.js";
import playerRoutes from "./player.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: playerRoutes, prefix: "/players" }]);
});

afterAll(async () => {
  await app.close();
});

describe("player.controller", () => {
  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/players/me" });
    expect(res.statusCode).toBe(401);
  });

  it("returns the caller without leaking secrets", async () => {
    const me = await createPlayer();
    const res = await app.inject({
      method: "GET",
      url: "/players/me",
      headers: authHeader(app, me.id, randomUUID()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBe(me.id);
    expect(body.passwordHash).toBeUndefined();
    expect(body.email).toBeUndefined();
  });

  it("never leaks another player's password hash or email", async () => {
    const me = await createPlayer();
    const other = await createPlayer();
    const res = await app.inject({
      method: "GET",
      url: `/players/${other.id}`,
      headers: authHeader(app, me.id, randomUUID()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBe(other.id);
    expect(body.passwordHash).toBeUndefined();
    expect(body.email).toBeUndefined();
  });

  it("never leaks another player's role or moderation state", async () => {
    const me = await createPlayer();
    const other = await createPlayer({ role: "admin", isMuted: true, mutedReason: "spam" });
    const res = await app.inject({
      method: "GET",
      url: `/players/${other.id}`,
      headers: authHeader(app, me.id, randomUUID()),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBe(other.id);
    expect(body.username).toBe(other.username);
    expect(body.role).toBeUndefined();
    expect(body.isMuted).toBeUndefined();
    expect(body.mutedReason).toBeUndefined();
    expect(body.isBanned).toBeUndefined();
  });

  it("404 for an unknown player", async () => {
    const me = await createPlayer();
    const res = await app.inject({
      method: "GET",
      url: `/players/${randomUUID()}`,
      headers: authHeader(app, me.id, randomUUID()),
    });
    expect(res.statusCode).toBe(404);
  });
});
