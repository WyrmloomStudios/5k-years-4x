import { describe, expect, it } from "vitest";
import { buildings } from "../db/schema.js";
import { createKingdom, testDb } from "../test/db.js";
import { AllianceService } from "./alliance.service.js";
import { KingdomsService } from "./kingdoms.service.js";

const svc = new KingdomsService(testDb);
const allianceSvc = new AllianceService(testDb);

describe("KingdomsService", () => {
  it("returns kingdoms with owner username and default stats", async () => {
    const k = await createKingdom();

    const all = await svc.getKingdoms();

    expect(all).toHaveLength(1);
    expect(all[0]!.id).toBe(k.id);
    expect(all[0]!.kills).toBe(0);
    expect(all[0]!.deaths).toBe(0);
    expect(all[0]!.playerUsername).not.toBe("");
  });

  it("returns every kingdom", async () => {
    await createKingdom();
    await createKingdom();
    expect(await svc.getKingdoms()).toHaveLength(2);
  });

  it("returns the owner's alliance tag when they are in an alliance", async () => {
    const k = await createKingdom();
    await allianceSvc.createAlliance({
      leaderPlayerId: k.playerId,
      name: "Tag Bearers",
      tag: "TAGS",
      description: "A test alliance.",
      language: "EN-US",
      joinType: "application",
    });

    const all = await svc.getKingdoms();

    expect(all[0]!.allianceTag).toBe("TAGS");
  });

  it("returns the castle's level so the map can draw its tier", async () => {
    const k = await createKingdom();
    await testDb.insert(buildings).values({
      kingdomId: k.id,
      type: "castle",
      level: 4,
      x: 0,
      z: 0,
    });
    await testDb.insert(buildings).values({
      kingdomId: k.id,
      type: "farm",
      level: 9,
      x: 4,
      z: 4,
    });

    const all = await svc.getKingdoms();

    expect(all).toHaveLength(1);
    expect(all[0]!.castleLevel).toBe(4);
  });

  it("reports castle level 1 for a kingdom with no castle row", async () => {
    await createKingdom();

    const all = await svc.getKingdoms();

    expect(all[0]!.castleLevel).toBe(1);
  });

  it("returns an empty alliance tag when the owner has no alliance", async () => {
    await createKingdom();

    const all = await svc.getKingdoms();

    expect(all[0]!.allianceTag).toBe("");
  });
});
