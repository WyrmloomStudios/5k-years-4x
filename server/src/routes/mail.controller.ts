import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mailCategoryEnum } from "../db/schema.js";

const listQuerySchema = z.object({
  category: z.enum(mailCategoryEnum.enumValues).optional(),
  favorite: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  before: z.string().datetime().optional(),
  beforeId: z.string().uuid().optional(),
  after: z.string().datetime().optional(),
});

const mailParamsSchema = z.object({
  mailId: z.string().uuid(),
});

const attachmentParamsSchema = z.object({
  attachmentId: z.string().uuid(),
});

const idsSchema = z.object({
  mailIds: z.array(z.string().uuid()).min(1).max(100),
});

const claimAllSchema = z.object({
  category: z.enum(mailCategoryEnum.enumValues).optional(),
});

const favoriteSchema = z.object({
  isFavorite: z.boolean(),
});

const clientErrors: Record<string, number> = {
  MAIL_NOT_FOUND: 404,
  ATTACHMENT_NOT_FOUND: 404,
  ALREADY_CLAIMED: 409,
  NO_ATTACHMENTS: 400,
  UNCLAIMED_ATTACHMENTS: 409,
  FAVORITED: 409,
};

function handleError(app: FastifyInstance, reply: any, err: any) {
  const status = clientErrors[err.message];
  if (status) return reply.status(status).send({ error: err.message });
  app.log.error(err);
  return reply.status(500).send({ error: "Internal server error" });
}

export default async function mailRoutes(app: FastifyInstance) {
  app.get("/", async (req, reply) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const { category, favorite, limit, before, beforeId, after } = parsed.data;
    const cursor = before && beforeId ? { before, beforeId } : undefined;
    const newerThan = after ? { after } : undefined;

    try {
      const result = await app.mail.getMail({
        recipientKingdomId: req.player.kingdomId,
        category,
        favorite,
        limit,
        cursor,
        newerThan,
      });
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/unread-count", async (req, reply) => {
    try {
      const count = await app.mail.getUnreadCount(req.player.kingdomId);
      return reply.send({ count });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/read", async (req, reply) => {
    const parsed = idsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.markRead(
        req.player.kingdomId,
        parsed.data.mailIds,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/claim-all", async (req, reply) => {
    const parsed = claimAllSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.claimAll(
        req.player.kingdomId,
        parsed.data.category,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/attachments/:attachmentId/claim", async (req, reply) => {
    const parsed = attachmentParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.claimAttachment(
        req.player.kingdomId,
        parsed.data.attachmentId,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.delete("/", async (req, reply) => {
    const parsed = idsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.deleteMail(
        req.player.kingdomId,
        parsed.data.mailIds,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.get("/:mailId", async (req, reply) => {
    const parsed = mailParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const detail = await app.mail.getMailDetail(
        req.player.kingdomId,
        parsed.data.mailId,
      );
      return reply.send({ mail: detail });
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/:mailId/favorite", async (req, reply) => {
    const params = mailParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: params.error.flatten() });
    }
    const body = favoriteSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.flatten() });
    }

    try {
      const result = await app.mail.setFavorite(
        req.player.kingdomId,
        params.data.mailId,
        body.data.isFavorite,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.post("/:mailId/claim", async (req, reply) => {
    const parsed = mailParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.claim(
        req.player.kingdomId,
        parsed.data.mailId,
      );
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });

  app.delete("/:mailId", async (req, reply) => {
    const parsed = mailParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    try {
      const result = await app.mail.deleteMail(req.player.kingdomId, [
        parsed.data.mailId,
      ]);
      return reply.send(result);
    } catch (err) {
      return handleError(app, reply, err);
    }
  });
}
