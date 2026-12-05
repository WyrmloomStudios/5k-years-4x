import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  commanders,
  factionEnum,
  items,
  kingdoms,
  mailCategoryEnum,
  targetLanguageEnum,
} from "../db/schema.js";
import { eq, ilike } from "drizzle-orm";
import { roomRegistry } from "../registry/room.registry.js";
import { devToolsAllowed } from "../config/dev.config.js";
import { auditRequest } from "./command-audit.hooks.js";
import type { DeepLTargetLang } from "../services/translation.service.js";

const paramsSchema = z.object({
  kingdomId: z.string().uuid(),
});

const querySchema = z.object({
  category: z.enum(mailCategoryEnum.enumValues).optional(),
  title: z.string().max(255).optional(),
  body: z.string().max(2000).optional(),
  senderName: z.string().max(64).optional(),
  itemKey: z.string().min(1).optional(),
  quantity: z.coerce.number().int().min(1).max(9999).optional(),
});

const devLoginSchema = z.object({
  slot: z.number().int().min(1).max(99),
  faction: z.enum(factionEnum.enumValues).default("orc"),
});

const translateBodySchema = z.object({
  text: z.string().min(1).max(500),
  to: z.array(z.string()).nonempty().optional(),
});

const unlockCommanderQuerySchema = z
  .object({
    commanderId: z.string().uuid().optional(),
    name: z.string().min(1).optional(),
    all: z
      .string()
      .optional()
      .transform((v) => v === "true"),
  })
  .refine((q) => Boolean(q.commanderId || q.name || q.all), {
    message: "Provide ?commanderId=<uuid>, ?name=<partial name>, or ?all=true",
  });

export default async function testRoutes(app: FastifyInstance) {
  app.addHook("onRequest", async (req, reply) => {
    if (!devToolsAllowed(req.ip))
      return reply.status(403).send({ error: "Forbidden" });
  });
  app.addHook("onResponse", async (req, reply) => {
    await auditRequest(req, reply, {
      source: "dev_api",
      actorName: "dev-tools",
    });
  });

  app.get("/mail/:kingdomId", async (req, reply) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    const query = querySchema.safeParse(req.query);
    if (!query.success) {
      return reply.status(400).send({ error: query.error.flatten() });
    }

    let attachments: { itemId: string; quantity: number }[] | undefined;
    if (query.data.itemKey) {
      const item = await db.query.items.findFirst({
        where: eq(items.key, query.data.itemKey),
      });
      if (!item) {
        return reply
          .status(404)
          .send({ error: `Item not found: ${query.data.itemKey}` });
      }
      attachments = [{ itemId: item.id, quantity: query.data.quantity ?? 1 }];
    }

    const [mail] = await app.mail.sendMailToRecipients(
      [params.data.kingdomId],
      {
        category: query.data.category ?? "system",
        senderName: query.data.senderName ?? "Test Sender",
        title: query.data.title ?? "Test Mail",
        body: query.data.body ?? "This is a test mail.",
        attachments,
      },
    );

    return reply.send({ ok: true, mail });
  });

  app.get("/unlock-commander/:kingdomId", async (req, reply) => {
    const params = paramsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    const query = unlockCommanderQuerySchema.safeParse(req.query);
    if (!query.success) {
      return reply.status(400).send({ error: query.error.flatten() });
    }

    const [kingdom] = await db
      .select({ id: kingdoms.id, playerId: kingdoms.playerId })
      .from(kingdoms)
      .where(eq(kingdoms.id, params.data.kingdomId))
      .limit(1);
    if (!kingdom) {
      return reply
        .status(404)
        .send({ error: `Kingdom not found: ${params.data.kingdomId}` });
    }

    const targets = await resolveCommanders(query.data);
    if ("error" in targets) {
      return reply.status(targets.status).send({ error: targets.error });
    }

    const unlocked: { commanderId: string; name: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];

    for (const target of targets.rows) {
      try {
        const commander = await app.commanders.unlockCommander(
          kingdom.id,
          target.id,
          { chargeMedals: false },
        );
        roomRegistry.sendCommanderUnlocked(kingdom.playerId, commander);
        unlocked.push({ commanderId: target.id, name: target.name });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "UNKNOWN";
        skipped.push({ name: target.name, reason });
      }
    }

    return reply.send({ ok: true, kingdomId: kingdom.id, unlocked, skipped });
  });

  app.post("/dev-login", async (req, reply) => {
    const body = devLoginSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    const { player, kingdom, created } = await app.auth.devSession(
      body.data.slot,
      body.data.faction,
    );
    const owned = new Set(
      (await app.commanders.getKingdomCommanders(kingdom.id)).map(
        (commander) => commander.commanderId,
      ),
    );
    for (const commander of await app.commanders.getAllCommanders()) {
      if (owned.has(commander.commanderId)) continue;
      await app.commanders
        .unlockCommander(kingdom.id, commander.commanderId, {
          chargeMedals: false,
        })
        .catch((error: unknown) => {
          if (!(error instanceof Error) || error.message !== "ALREADY_UNLOCKED")
            throw error;
        });
    }

    const token = app.jwt.sign(
      { playerId: player.id, kingdomId: kingdom.id },
      { expiresIn: "7d" },
    );

    return reply.send({
      token,
      player: { id: player.id, username: player.username, email: player.email },
      kingdom: {
        id: kingdom.id,
        name: kingdom.name,
        faction: kingdom.faction,
        mapX: kingdom.mapX,
        mapY: kingdom.mapY,
      },
      created,
    });
  });

  app.post("/translate", async (req, reply) => {
    const body = translateBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    if (!app.translation) {
      return reply
        .status(503)
        .send({ error: "Translation disabled — set DEEPL_API_KEY" });
    }
    const translation = app.translation;

    const supported = targetLanguageEnum.enumValues;
    let targets: DeepLTargetLang[] = [...supported];
    if (body.data.to) {
      const requested = body.data.to.map((code) => code.trim().toUpperCase());
      const invalid = requested.filter(
        (code) => !supported.includes(code as DeepLTargetLang),
      );
      if (invalid.length > 0) {
        return reply.status(400).send({
          error: `Unknown target(s): ${invalid.join(", ")}`,
          supported,
        });
      }
      targets = requested as DeepLTargetLang[];
    }

    const results: Record<string, unknown> = {};
    await Promise.all(
      targets.map(async (lang) => {
        try {
          results[lang] = await translation.translate({
            text: body.data.text,
            targetLang: lang,
          });
        } catch (err) {
          results[lang] = {
            error: err instanceof Error ? err.message : "TRANSLATION_FAILED",
          };
        }
      }),
    );

    return reply.send({ input: body.data.text, results });
  });
}

type CommanderTarget = { id: string; name: string };

async function resolveCommanders(query: {
  commanderId?: string | undefined;
  name?: string | undefined;
  all: boolean;
}): Promise<{ rows: CommanderTarget[] } | { error: string; status: number }> {
  const columns = { id: commanders.id, name: commanders.name };

  if (query.all) {
    const rows = await db.select(columns).from(commanders);
    if (rows.length === 0) {
      return { status: 404, error: "No commanders seeded." };
    }
    return { rows };
  }

  if (query.commanderId) {
    const rows = await db
      .select(columns)
      .from(commanders)
      .where(eq(commanders.id, query.commanderId))
      .limit(1);
    if (rows.length === 0) {
      return {
        status: 404,
        error: `Commander not found: ${query.commanderId}`,
      };
    }
    return { rows };
  }

  if (!query.name) {
    return { status: 400, error: "Provide commanderId, name, or all=true." };
  }

  const rows = await db
    .select(columns)
    .from(commanders)
    .where(ilike(commanders.name, `%${query.name}%`));

  if (rows.length === 0) {
    const known = await db.select(columns).from(commanders);
    return {
      status: 404,
      error: `No commander matches "${query.name}". Seeded: ${known
        .map((c) => c.name)
        .join(", ")}`,
    };
  }
  if (rows.length > 1) {
    return {
      status: 400,
      error: `"${query.name}" matches ${rows
        .map((c) => c.name)
        .join(", ")} — be more specific.`,
    };
  }

  return { rows };
}
