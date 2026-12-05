import { beforeEach, describe, expect, it, vi } from "vitest";
import { marches } from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import { createKingdom, testDb } from "../test/db.js";
import { MARCH_EMOTE_COOLDOWN_MS } from "../config/emote.config.js";
import { MarchService } from "./march.service.js";

async function insertMarch(
  kingdomId: string,
  status: "holding" | "arrived" = "holding",
) {
  const spot = {
    x: 20_000 + Math.random() * 10_000,
    y: 20_000 + Math.random() * 10_000,
  };
  const now = new Date();
  const [march] = await testDb
    .insert(marches)
    .values({
      attackerKingdomId: kingdomId,
      type: "attack",
      status,
      startX: spot.x,
      startY: spot.y,
      endX: spot.x,
      endY: spot.y,
      speedUnitsPerSecond: 1,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: now,
    })
    .returning();
  return march!;
}

describe("MarchService.sendMarchEmote", () => {
  let clock: number;
  let svc: MarchService;
  let kingdom: Awaited<ReturnType<typeof createKingdom>>;
  let broadcast: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    clock = 1_000_000;
    svc = new MarchService(testDb, Math.random, () => clock);
    kingdom = await createKingdom();
    broadcast = vi.spyOn(roomRegistry, "broadcastMarchEmote");
    broadcast.mockClear();
  });

  it("broadcasts the emote for the owner's march", async () => {
    const march = await insertMarch(kingdom.id);

    const result = await svc.sendMarchEmote({
      kingdomId: kingdom.id,
      marchId: march.id,
      playerId: kingdom.playerId,
      emote: "charge",
    });

    expect(result).toEqual({ marchId: march.id, emote: "charge" });
    expect(broadcast).toHaveBeenCalledWith(march.id, "charge");
  });

  it("rate-limits each march until the cooldown passes", async () => {
    const march = await insertMarch(kingdom.id);
    const send = () =>
      svc.sendMarchEmote({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId,
        emote: "hello",
      });

    await send();
    clock += MARCH_EMOTE_COOLDOWN_MS - 1;
    await expect(send()).rejects.toThrow("EMOTE_COOLDOWN");
    clock += 1;
    await expect(send()).resolves.toMatchObject({ emote: "hello" });
    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it("keeps cooldowns separate per march", async () => {
    const first = await insertMarch(kingdom.id);
    const second = await insertMarch(kingdom.id);

    for (const march of [first, second]) {
      await svc.sendMarchEmote({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId,
        emote: "gg",
      });
    }

    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it("rejects another kingdom's march", async () => {
    const other = await createKingdom();
    const march = await insertMarch(other.id);

    await expect(
      svc.sendMarchEmote({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId,
        emote: "hello",
      }),
    ).rejects.toThrow("MARCH_NOT_FOUND");
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("rejects a player acting for a kingdom they don't own", async () => {
    const other = await createKingdom();
    const march = await insertMarch(kingdom.id);

    await expect(
      svc.sendMarchEmote({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: other.playerId,
        emote: "hello",
      }),
    ).rejects.toThrow("NOT_OWNER");
  });

  it("rejects a march that is off the map", async () => {
    const march = await insertMarch(kingdom.id, "arrived");

    await expect(
      svc.sendMarchEmote({
        kingdomId: kingdom.id,
        marchId: march.id,
        playerId: kingdom.playerId,
        emote: "hello",
      }),
    ).rejects.toThrow("INVALID_STATUS");
    expect(broadcast).not.toHaveBeenCalled();
  });
});
