import { and, eq, ilike, or } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  commanders,
  items,
  itemTypeEnum,
  kingdomCommanders,
  kingdoms,
  players,
  type PlayerRole,
} from "../db/schema.js";
import type { ItemType } from "../db/seeds/item-seed.seed.js";
import {
  applyCommanderXp,
  talentPointsFor,
} from "../config/commander.config.js";
import {
  COMMAND_RATE_LIMIT,
  devCommandsEnabled,
  roleAtLeast,
} from "../config/dev.config.js";
import { roomRegistry } from "../registry/room.registry.js";
import type { ItemService } from "./item.service.js";
import { spawnNpcFromDefinition } from "../jobs/npc-spawner.job.js";
import { TRAINING_DUMMY_KEY } from "../db/seeds/npc-definitions.seed.js";
import { setKingdomRollOverride } from "./battle.service.js";
import { getTroopCatalog } from "../db/troop-catalog.js";
import {
  recordCasualties,
  type BattlefieldService,
} from "./battlefield.service.js";
import { recordCommand, type CommandAuditEntry } from "./command-audit.js";

export interface DevCommandActor {
  playerId: string;
  ipAddress: string | null;
}

export interface DevCommandContext {
  db: DB;
  items: ItemService;
  kingdomId: string;
  actor: DevCommandActor;
  battlefields?: BattlefieldService;
  viewport?: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

export interface DevCommandResult {
  message: string;
}

interface CommandTarget {
  kingdomId: string;
  playerId: string | null;
  label: string;
}

interface DevCommand {
  minimumRole: PlayerRole;
  minimumRoleForOthers: PlayerRole | null;
  target: (
    ctx: DevCommandContext,
    args: string[],
  ) => Promise<CommandTarget | null>;
  run: (
    ctx: DevCommandContext,
    args: string[],
    target: CommandTarget | null,
  ) => Promise<DevCommandResult>;
}

const COMMANDS: Record<string, DevCommand> = {
  give: {
    minimumRole: "gamemaster",
    minimumRoleForOthers: "admin",
    target: (ctx, args) =>
      args[0] ? findRecipient(ctx, args[0]) : Promise.resolve(null),
    run: handleGive,
  },
  addxp: {
    minimumRole: "gamemaster",
    minimumRoleForOthers: "admin",
    target: addXpTarget,
    run: handleAddXp,
  },
  dummy: {
    minimumRole: "gamemaster",
    minimumRoleForOthers: null,
    target: selfTarget,
    run: handleDummy,
  },
  crit: {
    minimumRole: "gamemaster",
    minimumRoleForOthers: null,
    target: selfTarget,
    run: handleCrit,
  },
  simdeaths: {
    minimumRole: "gamemaster",
    minimumRoleForOthers: null,
    target: selfTarget,
    run: handleSimDeaths,
  },
};

const LOWEST_COMMAND_ROLE: PlayerRole = "moderator";

const FAILURE_SUFFIX = "failed. The error is in the command audit log.";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const recentCommandTimesByPlayerId = new Map<string, number[]>();

export function resetCommandRateLimits(): void {
  recentCommandTimesByPlayerId.clear();
}

function withinRateLimit(playerId: string, nowMs: number): boolean {
  const recent = (recentCommandTimesByPlayerId.get(playerId) ?? []).filter(
    (at) => nowMs - at < COMMAND_RATE_LIMIT.windowMs,
  );
  const allowed = recent.length < COMMAND_RATE_LIMIT.max;
  if (allowed) recent.push(nowMs);
  recentCommandTimesByPlayerId.set(playerId, recent);
  return allowed;
}

export async function runDevCommand(
  ctx: DevCommandContext,
  raw: string,
): Promise<DevCommandResult> {
  const parts = raw
    .trim()
    .replace(/^\//, "")
    .split(/\s+/)
    .filter((part) => part.length > 0);
  const name = (parts.shift() ?? "").toLowerCase();

  const [actor] = await ctx.db
    .select({ username: players.username, role: players.role })
    .from(players)
    .where(eq(players.id, ctx.actor.playerId))
    .limit(1);

  const audit = (
    outcome: CommandAuditEntry["outcome"],
    detail: string,
    targetKingdomId: string | null = null,
  ) =>
    recordCommand(ctx.db, {
      source: "chat",
      playerId: ctx.actor.playerId,
      actorName: actor?.username ?? "unknown",
      actorRole: actor?.role ?? null,
      command: name || "(empty)",
      raw,
      targetKingdomId,
      outcome,
      detail,
      ipAddress: ctx.actor.ipAddress,
    });

  if (!devCommandsEnabled()) {
    await audit("disabled", "Dev commands are disabled on this server.");
    return { message: "Dev commands are disabled." };
  }

  if (!actor || !roleAtLeast(actor.role, LOWEST_COMMAND_ROLE)) {
    await audit("denied", "Caller has no command role.");
    return { message: "You are not authorized to run commands." };
  }

  if (!withinRateLimit(ctx.actor.playerId, Date.now())) {
    await audit("rate_limited", "Too many commands.");
    return { message: "Too many commands. Wait a few seconds." };
  }

  if (!name) {
    await audit("invalid", "Empty command.");
    return { message: "Empty command." };
  }

  const command = COMMANDS[name];
  if (!command) {
    await audit("unknown", "Unknown command.");
    return {
      message: `Unknown command: /${name}. Try: ${commandList(actor.role)}`,
    };
  }

  if (!roleAtLeast(actor.role, command.minimumRole)) {
    await audit("denied", `Needs ${command.minimumRole}.`);
    return { message: `/${name} needs the ${command.minimumRole} role.` };
  }

  let target: CommandTarget | null;
  try {
    target = await command.target(ctx, parts);
  } catch (error) {
    await audit("failed", errorDetail(error));
    return { message: `/${name} ${FAILURE_SUFFIX}` };
  }

  if (target && target.kingdomId !== ctx.kingdomId) {
    const needed = command.minimumRoleForOthers;
    if (needed === null || !roleAtLeast(actor.role, needed)) {
      await audit(
        "denied",
        needed === null
          ? "Command cannot target other kingdoms."
          : `Needs ${needed} to target other kingdoms.`,
        target.kingdomId,
      );
      return {
        message:
          needed === null
            ? `/${name} can only act on your own kingdom.`
            : `/${name} on another kingdom needs the ${needed} role.`,
      };
    }
  }

  try {
    const result = await command.run(ctx, parts, target);
    await audit("ok", result.message, target?.kingdomId ?? null);
    return result;
  } catch (error) {
    await audit("failed", errorDetail(error), target?.kingdomId ?? null);
    return { message: `/${name} ${FAILURE_SUFFIX}` };
  }
}

function errorDetail(error: unknown): string {
  if (error instanceof Error) return `${error.message}\n${error.stack ?? ""}`;
  return String(error);
}

function commandList(role: PlayerRole): string {
  return Object.entries(COMMANDS)
    .filter(([, command]) => roleAtLeast(role, command.minimumRole))
    .map(([commandName]) => `/${commandName}`)
    .join(", ");
}

async function selfTarget(ctx: DevCommandContext): Promise<CommandTarget> {
  return {
    kingdomId: ctx.kingdomId,
    playerId: ctx.actor.playerId,
    label: "your kingdom",
  };
}

async function addXpTarget(
  ctx: DevCommandContext,
  args: string[],
): Promise<CommandTarget | null> {
  const last = args[args.length - 1];
  if (args.length < 3 || !last || !UUID_PATTERN.test(last))
    return selfTarget(ctx);
  return findRecipient(ctx, last);
}

function parseCount(raw: string | undefined): number | null {
  const match = /^(\d+(?:\.\d+)?)([km])?$/i.exec((raw ?? "").trim());
  if (!match) return null;
  const base = Number(match[1]);
  const suffix = (match[2] ?? "").toLowerCase();
  const scale = suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1;
  const count = Math.round(base * scale);
  return count > 0 ? count : null;
}

async function handleSimDeaths(
  ctx: DevCommandContext,
  args: string[],
): Promise<DevCommandResult> {
  const usage = "Usage: /simdeaths <count e.g. 500k> [radiusTiles=6] [x y]";
  const count = parseCount(args[0]);
  if (!count) return { message: usage };
  const radius = args[1] !== undefined ? Number(args[1]) : 6;
  if (!Number.isFinite(radius) || radius < 0 || radius > 60) {
    return { message: `${usage} - radius must be 0 to 60 tiles.` };
  }

  let center: { x: number; y: number } | null = null;
  if (args.length >= 4) {
    const x = Number(args[2]);
    const y = Number(args[3]);
    if (Number.isFinite(x) && Number.isFinite(y)) center = { x, y };
  } else if (ctx.viewport) {
    center = {
      x: (ctx.viewport.minX + ctx.viewport.maxX) / 2,
      y: (ctx.viewport.minY + ctx.viewport.maxY) / 2,
    };
  }
  if (!center) {
    const kingdom = await ctx.db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, ctx.kingdomId),
      columns: { mapX: true, mapY: true },
    });
    if (!kingdom)
      return { message: "No viewport or kingdom to place deaths at." };
    center = { x: kingdom.mapX + 4, y: kingdom.mapY };
  }

  const catalog = await getTroopCatalog(ctx.db);
  const weights: Record<string, number> = {
    infantry: 0.45,
    spearmen: 0.15,
    archer: 0.25,
    cavalry: 0.15,
  };
  const lowestByType = new Map<
    string,
    { type: string; faction: string; tier: number }
  >();
  for (const entry of catalog.values()) {
    if (!weights[entry.type]) continue;
    const current = lowestByType.get(entry.type);
    if (!current || entry.tier < current.tier) {
      lowestByType.set(entry.type, {
        type: entry.type,
        faction: entry.faction,
        tier: entry.tier,
      });
    }
  }
  const looks = [...lowestByType.values()].map((look) => ({
    ...look,
    weight: weights[look.type]!,
  }));
  const totalWeight = looks.reduce((sum, look) => sum + look.weight, 0) || 1;

  const samples = Math.max(1, Math.min(48, Math.ceil(radius * radius)));
  const perSample = count / samples;
  for (let index = 0; index < samples; index++) {
    const angle = Math.random() * Math.PI * 2;
    const distance =
      radius * Math.sqrt(Math.random()) * (0.4 + 0.6 * Math.random());
    const x = center.x + Math.cos(angle) * distance;
    const y = center.y + Math.sin(angle) * distance;
    recordCasualties(
      x,
      y,
      perSample,
      looks.map((look) => ({
        type: look.type,
        faction: look.faction,
        tier: look.tier,
        count: (perSample * look.weight) / totalWeight,
      })),
    );
  }

  const changed = ctx.battlefields ? await ctx.battlefields.flush() : [];
  return {
    message: `Simulated ${count.toLocaleString()} deaths around (${center.x.toFixed(1)}, ${center.y.toFixed(1)}) across ${changed.length} cell(s).`,
  };
}

async function handleCrit(
  ctx: DevCommandContext,
  args: string[],
): Promise<DevCommandResult> {
  const usage = "Usage: /crit <chance 0-100> [critDamage e.g. 2] | /crit off";
  const first = (args[0] ?? "").toLowerCase();
  if (!first) return { message: usage };

  if (first === "off" || first === "reset") {
    const cleared = setKingdomRollOverride(ctx.kingdomId, null);
    return {
      message: `Crit override cleared (${cleared} live army(ies) keep their current rolls until the fight ends).`,
    };
  }

  const chancePercent = Number(first);
  if (
    !Number.isFinite(chancePercent) ||
    chancePercent < 0 ||
    chancePercent > 100
  ) {
    return { message: `${usage} - chance must be 0 to 100.` };
  }
  const override: { critChance: number; critDamage?: number } = {
    critChance: chancePercent / 100,
  };
  if (args[1] !== undefined) {
    const critDamage = Number(args[1]);
    if (!Number.isFinite(critDamage) || critDamage < 1 || critDamage > 10) {
      return { message: `${usage} - critDamage must be 1 to 10.` };
    }
    override.critDamage = critDamage;
  }

  const updated = setKingdomRollOverride(ctx.kingdomId, override);
  const damageText =
    override.critDamage !== undefined ? `, ×${override.critDamage} damage` : "";
  return {
    message: `Crit chance ${chancePercent}%${damageText} on your armies (${updated} fighting now, new marches too). /crit off to clear.`,
  };
}

async function handleDummy(
  ctx: DevCommandContext,
  args: string[],
): Promise<DevCommandResult> {
  const definitionKey = args[0] ?? TRAINING_DUMMY_KEY;

  const kingdom = await ctx.db.query.kingdoms.findFirst({
    where: eq(kingdoms.id, ctx.kingdomId),
    columns: { mapX: true, mapY: true },
  });
  if (!kingdom) return { message: "Kingdom not found." };
  const spawned = await spawnNpcFromDefinition({
    definitionKey,
    nearX: kingdom.mapX,
    nearY: kingdom.mapY,
  });
  if (!spawned) {
    return {
      message:
        `Could not place "${definitionKey}" — unknown definition key, no ` +
        `spawn region seeded, or no free tile near your city.`,
    };
  }

  return {
    message: `Spawned ${spawned.name} at (${spawned.mapX}, ${spawned.mapY}).`,
  };
}

async function handleAddXp(
  ctx: DevCommandContext,
  args: string[],
  target: CommandTarget | null,
): Promise<DevCommandResult> {
  const usage = "Usage: /addxp <amount> <commander name> [kingdomId]";

  const amount = Number(args[0]);
  if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000) {
    return {
      message: `${usage} - amount must be a whole number, 1 to 10000000.`,
    };
  }

  const rest = args.slice(1);
  const last = rest[rest.length - 1];
  if (rest.length >= 2 && last && UUID_PATTERN.test(last)) rest.pop();
  if (!target) return { message: `No kingdom matches ${last}.` };

  const commanderName = rest.join(" ");
  if (!commanderName) return { message: usage };

  const [commander] = await ctx.db
    .select({ id: commanders.id, name: commanders.name })
    .from(commanders)
    .where(ilike(commanders.name, commanderName))
    .limit(1);
  if (!commander) {
    return { message: `Unknown commander: ${commanderName}` };
  }

  const [owned] = await ctx.db
    .select({
      id: kingdomCommanders.id,
      level: kingdomCommanders.level,
      experience: kingdomCommanders.experience,
      starCount: kingdomCommanders.starCount,
    })
    .from(kingdomCommanders)
    .where(
      and(
        eq(kingdomCommanders.kingdomId, target.kingdomId),
        eq(kingdomCommanders.commanderId, commander.id),
      ),
    )
    .limit(1);
  if (!owned) {
    return {
      message: `${commander.name} is not unlocked in ${target.label}.`,
    };
  }

  const progress = applyCommanderXp(owned.level, owned.experience, amount);

  await ctx.db
    .update(kingdomCommanders)
    .set({ level: progress.level, experience: progress.experience })
    .where(eq(kingdomCommanders.id, owned.id));

  if (target.playerId) {
    roomRegistry.sendCommanderProgress(target.playerId, {
      kingdomCommanderId: owned.id,
      name: commander.name,
      level: progress.level,
      levelBefore: owned.level,
      experience: progress.experience,
      gainedXp: amount,
      leveledUp: progress.level > owned.level,
    });
  }

  const talentPoints = talentPointsFor(progress.level, owned.starCount);

  return {
    message:
      `+${amount} XP to ${commander.name}: level ${owned.level} -> ` +
      `${progress.level}, ${progress.experience} xp banked, ` +
      `${talentPoints} talent points.`,
  };
}

const GIVE_USAGE =
  "Usage: /give <me | player | kingdom | kingdomId> <item key | item name | item type> [amount, e.g. 5 or 10k]";
const MAX_GIVE_AMOUNT = 100_000_000;
const ITEM_TYPES: readonly ItemType[] = itemTypeEnum.enumValues;

async function handleGive(
  ctx: DevCommandContext,
  args: string[],
  recipient: CommandTarget | null,
): Promise<DevCommandResult> {
  if (args.length < 2) return { message: GIVE_USAGE };

  const recipientName = args[0]!;
  const lastArgument = args[args.length - 1];
  const parsedAmount = args.length >= 3 ? parseCount(lastArgument) : null;
  const amount = parsedAmount ?? 1;
  const itemQuery = args
    .slice(1, parsedAmount === null ? args.length : -1)
    .join(" ");
  if (!itemQuery) return { message: GIVE_USAGE };
  if (amount > MAX_GIVE_AMOUNT) {
    return { message: `Amount must be at most ${MAX_GIVE_AMOUNT}.` };
  }

  if (!recipient) {
    return {
      message: `No player or kingdom matches "${recipientName}". ${GIVE_USAGE}`,
    };
  }

  const granted = await findItemsToGive(ctx, itemQuery);
  if (granted.length === 0) {
    return { message: `No item matches "${itemQuery}". ${GIVE_USAGE}` };
  }

  await ctx.db.transaction(async (tx) => {
    for (const item of granted)
      await ctx.items.grantItem(recipient.kingdomId, item.id, amount, tx);
  });
  if (recipient.playerId) roomRegistry.sendInventoryChanged(recipient.playerId);

  const what =
    granted.length === 1
      ? granted[0]!.name
      : `${granted.length} ${itemQuery} items`;
  return { message: `Gave ${amount}x ${what} to ${recipient.label}.` };
}

async function findRecipient(
  ctx: DevCommandContext,
  name: string,
): Promise<CommandTarget | null> {
  const recipientColumns = {
    kingdomId: kingdoms.id,
    playerId: kingdoms.playerId,
    kingdomName: kingdoms.name,
    username: players.username,
  };
  const lowered = name.toLowerCase();
  const condition =
    lowered === "me" || lowered === "self"
      ? eq(kingdoms.id, ctx.kingdomId)
      : UUID_PATTERN.test(name)
        ? eq(kingdoms.id, name)
        : or(ilike(players.username, name), ilike(kingdoms.name, name));
  const [match] = await ctx.db
    .select(recipientColumns)
    .from(kingdoms)
    .leftJoin(players, eq(kingdoms.playerId, players.id))
    .where(condition)
    .limit(1);
  if (!match) return null;
  return {
    kingdomId: match.kingdomId,
    playerId: match.playerId,
    label: match.username
      ? `${match.username} (${match.kingdomName})`
      : match.kingdomName,
  };
}

async function findItemsToGive(
  ctx: DevCommandContext,
  query: string,
): Promise<{ id: string; name: string }[]> {
  const itemColumns = { id: items.id, name: items.name };
  const [byKey] = await ctx.db
    .select(itemColumns)
    .from(items)
    .where(or(eq(items.key, query), ilike(items.name, query)))
    .limit(1);
  if (byKey) return [byKey];

  const lowered = query.toLowerCase();
  const type = lowered === "gear" ? "equipment" : lowered;
  if (!ITEM_TYPES.includes(type as ItemType)) return [];
  return ctx.db
    .select(itemColumns)
    .from(items)
    .where(eq(items.type, type as ItemType))
    .orderBy(items.key);
}
