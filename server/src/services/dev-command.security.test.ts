import { and, desc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  commandAudit,
  kingdomInventory,
  players,
  type PlayerRole,
} from "../db/schema.js";
import {
  COMMAND_RATE_LIMIT,
  devToolsAllowed,
  isLocalNetworkAddress,
} from "../config/dev.config.js";
import { createItem, createKingdom, testDb } from "../test/db.js";
import {
  resetCommandRateLimits,
  runDevCommand,
} from "./dev-command.service.js";
import { ItemService } from "./item.service.js";

const itemService = new ItemService(testDb);
const originalNodeEnv = process.env.NODE_ENV;
const originalDevFlag = process.env.ENABLE_DEV_COMMANDS;

beforeEach(() => resetCommandRateLimits());

afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv;
  if (originalDevFlag === undefined) delete process.env.ENABLE_DEV_COMMANDS;
  else process.env.ENABLE_DEV_COMMANDS = originalDevFlag;
});

async function callerWithRole(role: PlayerRole) {
  const kingdom = await createKingdom();
  await testDb
    .update(players)
    .set({ role })
    .where(eq(players.id, kingdom.playerId!));
  return kingdom;
}

function run(caller: { id: string; playerId: string | null }, raw: string) {
  return runDevCommand(
    {
      db: testDb,
      items: itemService,
      kingdomId: caller.id,
      actor: { playerId: caller.playerId!, ipAddress: "127.0.0.1" },
    },
    raw,
  );
}

async function lastAudit(playerId: string) {
  const [row] = await testDb
    .select()
    .from(commandAudit)
    .where(eq(commandAudit.playerId, playerId))
    .orderBy(desc(commandAudit.createdAt))
    .limit(1);
  return row;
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

describe("command permissions", () => {
  it("refuses players without a command role and records the attempt", async () => {
    const caller = await callerWithRole("player");
    const crate = await createItem();

    const result = await run(caller, `/give me ${crate.key} 5`);

    expect(result.message).toBe("You are not authorized to run commands.");
    expect(await heldCount(caller.id, crate.id)).toBe(0);
    expect(await lastAudit(caller.playerId!)).toMatchObject({
      source: "chat",
      command: "give",
      outcome: "denied",
      actorRole: "player",
      ipAddress: "127.0.0.1",
    });
  });

  it("refuses commands above the caller's role", async () => {
    const caller = await callerWithRole("moderator");
    const crate = await createItem();

    const result = await run(caller, `/give me ${crate.key} 5`);

    expect(result.message).toContain("needs the gamemaster role");
    expect(await heldCount(caller.id, crate.id)).toBe(0);
  });

  it("lets a gamemaster act on their own kingdom only", async () => {
    const caller = await callerWithRole("gamemaster");
    const other = await createKingdom();
    const crate = await createItem();

    await run(caller, `/give me ${crate.key} 5`);
    const denied = await run(caller, `/give ${other.id} ${crate.key} 5`);

    expect(await heldCount(caller.id, crate.id)).toBe(5);
    expect(denied.message).toContain("needs the admin role");
    expect(await heldCount(other.id, crate.id)).toBe(0);
    expect(await lastAudit(caller.playerId!)).toMatchObject({
      outcome: "denied",
      targetKingdomId: other.id,
    });
  });

  it("checks the target of /addxp before touching another kingdom", async () => {
    const caller = await callerWithRole("gamemaster");
    const other = await createKingdom();

    const result = await run(caller, `/addxp 500 Alexander ${other.id}`);

    expect(result.message).toContain("needs the admin role");
  });

  it("lets an admin act on other kingdoms and records the target", async () => {
    const caller = await callerWithRole("admin");
    const other = await createKingdom();
    const crate = await createItem();

    await run(caller, `/give ${other.id} ${crate.key} 3`);

    expect(await heldCount(other.id, crate.id)).toBe(3);
    expect(await lastAudit(caller.playerId!)).toMatchObject({
      outcome: "ok",
      targetKingdomId: other.id,
    });
  });

  it("only lists commands the caller may run", async () => {
    const caller = await callerWithRole("moderator");

    const result = await run(caller, "/nope");

    expect(result.message).toContain("Unknown command: /nope");
    expect(result.message).not.toContain("/give");
  });
});

describe("command limits", () => {
  it("rate limits each player", async () => {
    const caller = await callerWithRole("admin");
    const crate = await createItem();

    for (let index = 0; index < COMMAND_RATE_LIMIT.max; index++)
      await run(caller, `/give me ${crate.key} 1`);
    const limited = await run(caller, `/give me ${crate.key} 1`);

    expect(limited.message).toContain("Too many commands");
    expect(await heldCount(caller.id, crate.id)).toBe(COMMAND_RATE_LIMIT.max);
    expect(await lastAudit(caller.playerId!)).toMatchObject({
      outcome: "rate_limited",
    });
  });

  it("refuses everything when dev commands are off", async () => {
    const caller = await callerWithRole("admin");
    const crate = await createItem();
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_DEV_COMMANDS;

    const result = await run(caller, `/give me ${crate.key} 1`);

    expect(result.message).toBe("Dev commands are disabled.");
    expect(await heldCount(caller.id, crate.id)).toBe(0);
    expect(await lastAudit(caller.playerId!)).toMatchObject({
      outcome: "disabled",
    });
  });
});

describe("dev tools network gate", () => {
  it("recognises loopback and private addresses only", () => {
    expect(isLocalNetworkAddress("127.0.0.1")).toBe(true);
    expect(isLocalNetworkAddress("::1")).toBe(true);
    expect(isLocalNetworkAddress("::ffff:192.168.1.20")).toBe(true);
    expect(isLocalNetworkAddress("10.4.5.6")).toBe(true);
    expect(isLocalNetworkAddress("172.20.0.3")).toBe(true);
    expect(isLocalNetworkAddress("8.8.8.8")).toBe(false);
    expect(isLocalNetworkAddress("172.32.0.1")).toBe(false);
    expect(isLocalNetworkAddress("")).toBe(false);
    expect(isLocalNetworkAddress(undefined)).toBe(false);
  });

  it("closes dev tools outside dev environments, even with the command flag on", () => {
    process.env.NODE_ENV = "production";
    process.env.ENABLE_DEV_COMMANDS = "true";

    expect(devToolsAllowed("127.0.0.1")).toBe(false);
  });
});
