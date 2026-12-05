import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp } from "../test/app.js";
import { eq } from "drizzle-orm";
import { createKingdom, testDb } from "../test/db.js";
import { kingdomTroops, kingdoms, troops } from "../db/schema.js";
import { DEV_KINGDOM_CLUSTER } from "../config/kingdom.config.js";
import testRoutes from "./test.controller.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: testRoutes, prefix: "/test" }]);
});

afterAll(async () => {
  await app.close();
});

describe("test.controller", () => {
  it("drops mail into a kingdom without auth (dev only)", async () => {
    const k = await createKingdom();
    const res = await app.inject({ method: "GET", url: `/test/mail/${k.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
  });

  it("400 on a non-uuid kingdom id", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/test/mail/not-a-uuid",
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 unlocking a commander for a non-uuid kingdom id", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/test/unlock-commander/not-a-uuid?all=true",
    });
    expect(res.statusCode).toBe(400);
  });

  it("400 unlocking without a commander selector", async () => {
    const k = await createKingdom();
    const res = await app.inject({
      method: "GET",
      url: `/test/unlock-commander/${k.id}`,
    });
    expect(res.statusCode).toBe(400);
  });
  it("dev-login returns a stable signed session per slot", async () => {
    const first = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 97 },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json();
    expect(firstBody.player.username).toBe("devplayer97");
    expect(firstBody.kingdom.id).toBeTruthy();
    const owned = await app.commanders.getKingdomCommanders(
      firstBody.kingdom.id,
    );
    const catalog = await app.commanders.getAllCommanders();
    expect(owned.length).toBe(catalog.length);

    const claims = app.jwt.verify<{ playerId: string; kingdomId: string }>(
      firstBody.token,
    );
    expect(claims.playerId).toBe(firstBody.player.id);
    expect(claims.kingdomId).toBe(firstBody.kingdom.id);

    const second = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 97 },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().created).toBe(false);
    expect(second.json().player.id).toBe(firstBody.player.id);
    expect(second.json().kingdom.id).toBe(firstBody.kingdom.id);
  });

  it("dev-login switches an existing dev kingdom to the requested faction", async () => {
    const orc = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 93, faction: "orc" },
    });
    const kingdomId = orc.json().kingdom.id;

    const human = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 93, faction: "human" },
    });
    expect(human.statusCode).toBe(200);
    expect(human.json().kingdom.faction).toBe("human");
    const [stored] = await testDb
      .select({ faction: kingdoms.faction })
      .from(kingdoms)
      .where(eq(kingdoms.id, kingdomId));
    expect(stored!.faction).toBe("human");

    const homeTroopFactions = await testDb
      .select({ faction: troops.faction })
      .from(kingdomTroops)
      .innerJoin(troops, eq(troops.id, kingdomTroops.troopId))
      .where(eq(kingdomTroops.kingdomId, kingdomId));
    expect(homeTroopFactions.every((row) => row.faction === "human")).toBe(
      true,
    );
  });

  it("dev-login keeps slots apart", async () => {
    const left = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 95 },
    });
    const right = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 96 },
    });
    expect(left.json().player.id).not.toBe(right.json().player.id);
    expect(left.json().kingdom.id).not.toBe(right.json().kingdom.id);
  });

  it("dev-login pulls a dev castle back into its cluster spot", async () => {
    const first = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 94 },
    });
    const kingdomId = first.json().kingdom.id;
    await testDb
      .update(kingdoms)
      .set({ mapX: 5 + Math.floor(Math.random() * 40), mapY: 950 })
      .where(eq(kingdoms.id, kingdomId));

    const again = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 94 },
    });
    const anchor = {
      x:
        DEV_KINGDOM_CLUSTER.originX +
        (93 % DEV_KINGDOM_CLUSTER.columns) * DEV_KINGDOM_CLUSTER.spacing,
      y:
        DEV_KINGDOM_CLUSTER.originY +
        Math.floor(93 / DEV_KINGDOM_CLUSTER.columns) *
          DEV_KINGDOM_CLUSTER.spacing,
    };
    const placed = again.json().kingdom;
    expect(
      Math.hypot(placed.mapX - anchor.x, placed.mapY - anchor.y),
    ).toBeLessThanOrEqual(DEV_KINGDOM_CLUSTER.searchRadius);
    const [stored] = await testDb
      .select({ mapX: kingdoms.mapX, mapY: kingdoms.mapY })
      .from(kingdoms)
      .where(eq(kingdoms.id, kingdomId));
    expect(stored).toEqual({ mapX: placed.mapX, mapY: placed.mapY });
  });

  it("dev accounts cannot be logged into with a known password", async () => {
    await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 93 },
    });
    await expect(
      app.auth.login({
        email: "devplayer93@dev.local",
        password: "devpassword123",
      }),
    ).rejects.toThrow("INVALID_CREDENTIALS");
  });

  it("400 on an out-of-range dev-login slot", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/test/dev-login",
      payload: { slot: 0 },
    });
    expect(res.statusCode).toBe(400);
  });
});
