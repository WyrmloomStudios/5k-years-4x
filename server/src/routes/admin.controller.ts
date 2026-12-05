import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { topUpKingdomTroops } from "../services/troop-topup.js";
import { db } from "../db/index.js";
import { items, kingdoms, mailCategoryEnum } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { auditRequest } from "./command-audit.hooks.js";

function isAdmin(req: any) {
  const secret = process.env.ADMIN_SECRET;
  const given = req.headers["x-admin-secret"];
  if (!secret || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const topUpSchema = z.object({
  kingdomId: z.string().uuid(),
  food: z.number().optional(),
  wood: z.number().optional(),
  stone: z.number().optional(),
  iron: z.number().optional(),
  gold: z.number().optional(),
});

const grantItemSchema = z.object({
  kingdomName: z.string().min(1),
  itemKey: z.string().min(1),
  quantity: z.number().int().min(1).max(9999).default(1),
});

const sendMailSchema = z.object({
  recipientKingdomIds: z.array(z.string().uuid()).min(1).max(1000),
  category: z.enum(mailCategoryEnum.enumValues).optional(),
  title: z.string().max(255).optional(),
  body: z.string().max(2000).optional(),
  senderName: z.string().max(64).optional(),
  attachments: z
    .array(
      z.object({
        itemKey: z.string().min(1),
        quantity: z.number().int().min(1).max(9999),
      }),
    )
    .optional(),
});

export default async function adminRoutes(app: FastifyInstance) {
  app.addHook("onResponse", async (req, reply) => {
    await auditRequest(req, reply, {
      source: "admin_api",
      actorName: isAdmin(req) ? "admin-secret" : "anonymous",
    });
  });

  app.post("/kingdoms/topup", async (req, reply) => {
    if (!isAdmin(req)) return reply.status(403).send({ error: "Forbidden" });

    const parsed = topUpSchema.safeParse(req.body);
    if (!parsed.success)
      return reply.status(400).send({ error: parsed.error.flatten() });

    const { kingdomId, food, wood, stone, iron, gold } = parsed.data;

    await db
      .update(kingdoms)
      .set({
        ...(food !== undefined && { food }),
        ...(wood !== undefined && { wood }),
        ...(stone !== undefined && { stone }),
        ...(iron !== undefined && { iron }),
        ...(gold !== undefined && { gold }),
        updatedAt: new Date(),
      })
      .where(eq(kingdoms.id, kingdomId));

    return reply.send({ ok: true });
  });

  app.post("/kingdoms/maxout", async (req, reply) => {
    if (!isAdmin(req)) return reply.status(403).send({ error: "Forbidden" });

    const { kingdomId } = z
      .object({ kingdomId: z.string().uuid() })
      .parse(req.body);

    const kingdom = await db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdomId),
    });

    if (!kingdom) return reply.status(404).send({ error: "Kingdom not found" });

    const MAXOUT_AMOUNT = 10000000;

    await db
      .update(kingdoms)
      .set({
        food: MAXOUT_AMOUNT,
        wood: MAXOUT_AMOUNT,
        stone: MAXOUT_AMOUNT,
        iron: MAXOUT_AMOUNT,
        gold: MAXOUT_AMOUNT,
        updatedAt: new Date(),
      })
      .where(eq(kingdoms.id, kingdomId));

    return reply.send({ ok: true });
  });

  app.post("/items/grant", async (req, reply) => {
    if (!isAdmin(req)) return reply.status(403).send({ error: "Forbidden" });

    const parsed = grantItemSchema.safeParse(req.body);
    if (!parsed.success)
      return reply.status(400).send({ error: parsed.error.flatten() });

    const { kingdomName, itemKey, quantity } = parsed.data;

    const kingdom = await db.query.kingdoms.findFirst({
      where: eq(kingdoms.name, kingdomName),
    });
    if (!kingdom) return reply.status(404).send({ error: "Kingdom not found" });

    const item = await db.query.items.findFirst({
      where: eq(items.key, itemKey),
    });
    if (!item) return reply.status(404).send({ error: "Item not found" });

    const row = await app.items.grantItem(kingdom.id, item.id, quantity);

    return reply.send({
      ok: true,
      kingdomName,
      itemKey,
      quantity: row?.quantity,
    });
  });

  app.post("/mail/send", async (req, reply) => {
    if (!isAdmin(req)) return reply.status(403).send({ error: "Forbidden" });

    const parsed = sendMailSchema.safeParse(req.body);
    if (!parsed.success)
      return reply.status(400).send({ error: parsed.error.flatten() });

    const {
      recipientKingdomIds,
      category,
      title,
      body,
      senderName,
      attachments,
    } = parsed.data;

    let resolvedAttachments: { itemId: string; quantity: number }[] | undefined;
    if (attachments?.length) {
      resolvedAttachments = [];
      for (const a of attachments) {
        const item = await db.query.items.findFirst({
          where: eq(items.key, a.itemKey),
        });
        if (!item)
          return reply
            .status(404)
            .send({ error: `Item not found: ${a.itemKey}` });
        resolvedAttachments.push({ itemId: item.id, quantity: a.quantity });
      }
    }

    const rows = await app.mail.sendMailToRecipients(recipientKingdomIds, {
      category,
      title,
      body,
      senderName,
      attachments: resolvedAttachments,
    });

    return reply.send({ ok: true, sent: rows.length });
  });

  app.post("/troops/topup", async (req, reply) => {
    if (!isAdmin(req)) return reply.status(403).send({ error: "Forbidden" });

    const { kingdomId } = z
      .object({ kingdomId: z.string().uuid() })
      .parse(req.body);

    const result = await topUpKingdomTroops(db, kingdomId);
    if (!result) return reply.status(404).send({ error: "Kingdom not found" });

    return reply.send({ ok: true, ...result });
  });
}
