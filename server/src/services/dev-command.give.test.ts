import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { kingdomInventory, kingdoms, players } from "../db/schema.js";
import { createItem, createKingdom, createPlayer, testDb } from "../test/db.js";
import {
  resetCommandRateLimits,
  runDevCommand,
} from "./dev-command.service.js";
import { ItemService } from "./item.service.js";

const itemService = new ItemService(testDb);

beforeEach(() => resetCommandRateLimits());

async function give(callerKingdomId: string, command: string) {
  const [caller] = await testDb
    .select({ playerId: kingdoms.playerId })
    .from(kingdoms)
    .where(eq(kingdoms.id, callerKingdomId));
  await testDb
    .update(players)
    .set({ role: "admin" })
    .where(eq(players.id, caller!.playerId!));
  return runDevCommand(
    {
      db: testDb,
      items: itemService,
      kingdomId: callerKingdomId,
      actor: { playerId: caller!.playerId!, ipAddress: "127.0.0.1" },
    },
    command,
  );
}

async function heldCount(kingdomId: string, itemId: string): Promise<number> {
  const [row] = await testDb
    .select({ quantity: kingdomInventory.quantity })
    .from(kingdomInventory)
    .where(
      and(
        eq(kingdomInventory.kingdomId, kingdomId),
        eq(kingdomInventory.itemId, itemId),
      ),
    );
  return row?.quantity ?? 0;
}

describe("/give", () => {
  it("gives the caller an item by key", async () => {
    const caller = await createKingdom();
    const crate = await createItem();

    const result = await give(caller.id, `/give me ${crate.key} 5`);

    expect(result.message).toContain(`Gave 5x ${crate.name}`);
    expect(await heldCount(caller.id, crate.id)).toBe(5);
  });

  it("defaults to one and reads k and m amounts", async () => {
    const caller = await createKingdom();
    const crate = await createItem();

    await give(caller.id, `/give self ${crate.key}`);
    await give(caller.id, `/give self ${crate.key} 2k`);

    expect(await heldCount(caller.id, crate.id)).toBe(2001);
  });

  it("gives another player by username and an item by its spaced name", async () => {
    const caller = await createKingdom();
    const player = await createPlayer();
    const recipient = await createKingdom(player.id);
    const sword = await createItem({
      name: `Test Blade ${Date.now()}`,
      type: "equipment",
      equipmentSlot: "weapon",
      effect: null,
    });

    const result = await give(
      caller.id,
      `/give ${player.username.toUpperCase()} ${sword.name.toLowerCase()} 2`,
    );

    expect(result.message).toContain(player.username);
    expect(await heldCount(recipient.id, sword.id)).toBe(2);
    expect(await heldCount(caller.id, sword.id)).toBe(0);
  });

  it("gives a kingdom by name or id", async () => {
    const caller = await createKingdom();
    const recipient = await createKingdom();
    const crate = await createItem();

    await give(caller.id, `/give ${recipient.name} ${crate.key} 3`);
    await give(caller.id, `/give ${recipient.id} ${crate.key} 4`);

    expect(await heldCount(recipient.id, crate.id)).toBe(7);
  });

  it("gives one of every item of a type", async () => {
    const caller = await createKingdom();
    const helm = await createItem({
      type: "equipment",
      equipmentSlot: "helmet",
      effect: null,
    });
    const boots = await createItem({
      type: "equipment",
      equipmentSlot: "boots",
      effect: null,
    });
    const crate = await createItem();

    const result = await give(caller.id, "/give me gear 1");

    expect(result.message).toMatch(/Gave 1x \d+ gear items/);
    expect(await heldCount(caller.id, helm.id)).toBe(1);
    expect(await heldCount(caller.id, boots.id)).toBe(1);
    expect(await heldCount(caller.id, crate.id)).toBe(0);
  });

  it("explains unknown recipients, items and missing arguments", async () => {
    const caller = await createKingdom();
    const crate = await createItem();

    expect(
      (await give(caller.id, `/give nobody_${Date.now()} ${crate.key}`))
        .message,
    ).toContain("No player or kingdom");
    expect(
      (await give(caller.id, "/give me no_such_item_key 1")).message,
    ).toContain("No item matches");
    expect((await give(caller.id, "/give me")).message).toContain(
      "Usage: /give",
    );
  });
});
