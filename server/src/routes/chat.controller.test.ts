import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authHeader, buildTestApp } from "../test/app.js";
import { allyKingdoms, createKingdom } from "../test/db.js";
import chatRoutes from "./chat.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: chatRoutes, prefix: "/chat" }]);
});

afterAll(async () => {
  await app.close();
});

describe("chat.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      payload: { channel: "kingdom", content: "hi" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("sends a kingdom message", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "kingdom", content: "gg" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().message.content).toBe("gg");
  });

  it("400 on empty content", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "kingdom", content: "" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on over-long content", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "kingdom", content: "x".repeat(501) },
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on a DM with no recipient", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "player", content: "hi" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("429 when a second message lands inside the cooldown", async () => {
    const first = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "kingdom", content: "one" },
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "kingdom", content: "two" },
    });
    expect(second.statusCode).toBe(429);
    expect(second.json().error).toBe("RATE_LIMITED");
    expect(second.json().retryAfterMs).toBeGreaterThan(0);
  });

  it("403 posting to an alliance the sender is not in", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: {
        channel: "alliance",
        content: "hi",
        sentToAllianceId: randomUUID(),
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("NOT_IN_ALLIANCE");
  });

  it("501 on the unimplemented group channel", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/chat",
      headers: auth,
      payload: { channel: "group", content: "hi" },
    });
    expect(res.statusCode).toBe(501);
  });

  it("403 reading the history of an alliance the reader is not in", async () => {
    const outsiders = [await createKingdom(), await createKingdom()];
    const allianceId = await allyKingdoms(...outsiders);

    const res = await app.inject({
      method: "GET",
      url: `/chat?channel=alliance&allianceId=${allianceId}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("NOT_IN_ALLIANCE");
  });

  it("members read their alliance's history", async () => {
    const member = await createKingdom();
    const allianceId = await allyKingdoms(member, await createKingdom());

    const res = await app.inject({
      method: "GET",
      url: `/chat?channel=alliance&allianceId=${allianceId}`,
      headers: authHeader(app, member.playerId, member.id),
    });
    expect(res.statusCode).toBe(200);
  });

  it("400 reading a DM scope with no counterpart", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/chat?channel=player",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });
});
