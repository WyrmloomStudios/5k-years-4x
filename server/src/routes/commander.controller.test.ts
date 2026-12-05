import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_CUSTOM_SKILL_SLOTS } from "../config/commander.config.js";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom } from "../test/db.js";
import commanderRoutes from "./commander.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([
    { plugin: commanderRoutes, prefix: "/commanders" },
  ]);
});

afterAll(async () => {
  await app.close();
});

describe("commander.controller", () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    const k = await createKingdom();
    auth = authHeader(app, k.playerId, k.id);
  });

  it("401 without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/commanders/kingdom" });
    expect(res.statusCode).toBe(401);
  });

  it("returns the kingdom's commanders (none yet)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/commanders/kingdom",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().commanders).toEqual([]);
  });

  it("400 on an invalid unlock body", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/commanders/unlock",
      headers: auth,
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it("404 when unlocking an unknown commander", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/commanders/unlock",
      headers: auth,
      payload: { commanderId: randomUUID() },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("COMMANDER_NOT_FOUND");
  });

  it.each([0, MAX_CUSTOM_SKILL_SLOTS + 1])(
    "400 on equip slot %s",
    async (slotNumber) => {
      const res = await app.inject({
        method: "POST",
        url: "/commanders/equip-custom",
        headers: auth,
        payload: {
          kingdomCommanderId: randomUUID(),
          skillId: randomUUID(),
          slotNumber,
        },
      });
      expect(res.statusCode).toBe(400);
    },
  );

  it("404 on medal-costs for an unknown commander", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/commanders/${randomUUID()}/medal-costs`,
      headers: auth,
    });
    expect(res.statusCode).toBe(404);
  });

  it("400 on medal-costs with a bad id", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/commanders/not-a-uuid/medal-costs",
      headers: auth,
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 on an invalid upgrade-star body", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/commanders/upgrade-star",
      headers: auth,
      payload: { kingdomCommanderId: "nope" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("404 on upgrade-star for an unknown commander", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/commanders/upgrade-star",
      headers: auth,
      payload: { kingdomCommanderId: randomUUID() },
    });
    expect(res.statusCode).toBe(404);
  });

  it("serves the custom slot cap in /config", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/commanders/config",
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().maxCustomSkillSlots).toBe(MAX_CUSTOM_SKILL_SLOTS);
  });
});
