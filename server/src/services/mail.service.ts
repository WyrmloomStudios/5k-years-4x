import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  mail,
  mailAttachments,
  mailCategoryEnum,
  kingdomInventory,
  items,
  players,
} from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";

export type MailCategory = (typeof mailCategoryEnum.enumValues)[number];

export interface MailAttachmentInput {
  itemId: string;
  quantity: number;
}

export interface SendMailInput {
  recipientKingdomId: string;
  category?: MailCategory | undefined;
  title?: string | undefined;
  body?: string | undefined;
  senderId?: string | undefined;
  senderName?: string | undefined;
  payload?: ({ kind: string } & Record<string, unknown>) | undefined;
  attachments?: MailAttachmentInput[] | undefined;
  expiresAt?: Date | undefined;
}

export interface MailCursor {
  before: string;
  beforeId: string;
}

export interface MailNewerCursor {
  after: string;
}

const DEFAULT_PAGE = 20;
const MAX_PAGE = 50;

export const MAIL_PREVIEW_LENGTH = 120;

export function mailPreview(body: string | null): string {
  if (!body) return "";
  const firstLine =
    body
      .replace(/<[^>]*>/g, "")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .find((line) => line.length > 0) ?? "";
  return firstLine.length > MAIL_PREVIEW_LENGTH
    ? `${firstLine.slice(0, MAIL_PREVIEW_LENGTH - 1)}…`
    : firstLine;
}

export class MailService {
  constructor(private readonly db: DB) {}

  async sendMail(input: SendMailInput) {
    const { recipientKingdomId, ...rest } = input;
    const [row] = await this.sendMailToRecipients([recipientKingdomId], rest);
    return row;
  }

  async sendMailToRecipients(
    recipientKingdomIds: string[],
    input: Omit<SendMailInput, "recipientKingdomId">,
  ) {
    if (recipientKingdomIds.length === 0) return [];
    const attachments = input.attachments ?? [];

    let senderName = input.senderName ?? null;
    if (input.senderId) {
      const [sender] = await this.db
        .select({ username: players.username })
        .from(players)
        .where(eq(players.id, input.senderId))
        .limit(1);
      if (sender) senderName = sender.username;
    }

    const rows = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(mail)
        .values(
          recipientKingdomIds.map((recipientKingdomId) => ({
            recipientKingdomId,
            category: input.category ?? "system",
            title: input.title ?? null,
            body: input.body ?? null,
            senderId: input.senderId ?? null,
            senderName,
            payload: input.payload ?? null,
            hasAttachments: attachments.length > 0,
            expiresAt: input.expiresAt ?? null,
          })),
        )
        .returning();

      if (attachments.length > 0) {
        await tx.insert(mailAttachments).values(
          inserted.flatMap((row) =>
            attachments.map((a) => ({
              mailId: row.id,
              itemId: a.itemId,
              quantity: a.quantity,
            })),
          ),
        );
      }

      return inserted;
    });

    for (const row of rows) {
      roomRegistry.sendNewMail(row.recipientKingdomId, {
        id: row.id,
        category: row.category,
        senderId: row.senderId,
        senderName,
        title: row.title,
        preview: mailPreview(row.body),
        hasAttachments: row.hasAttachments,
        isRead: false,
        isClaimed: false,
        createdAt: row.createdAt,
      });
    }

    return rows;
  }

  async getMail(args: {
    recipientKingdomId: string;
    category?: MailCategory | undefined;
    favorite?: boolean | undefined;
    limit?: number | undefined;
    cursor?: MailCursor | undefined;
    newerThan?: MailNewerCursor | undefined;
  }) {
    const limit = Math.min(Math.max(args.limit ?? DEFAULT_PAGE, 1), MAX_PAGE);

    const filters = [
      eq(mail.recipientKingdomId, args.recipientKingdomId),
      isNull(mail.deletedAt),
    ];
    if (args.category) filters.push(eq(mail.category, args.category));
    if (args.favorite) filters.push(eq(mail.isFavorite, true));
    if (args.newerThan)
      filters.push(gte(mail.createdAt, new Date(args.newerThan.after)));
    if (args.cursor) {
      const c = new Date(args.cursor.before);
      filters.push(
        or(
          lt(mail.createdAt, c),
          and(eq(mail.createdAt, c), lt(mail.id, args.cursor.beforeId)),
        )!,
      );
    }

    const rows = await this.db
      .select({
        id: mail.id,
        category: mail.category,
        senderId: mail.senderId,
        senderName: sql<
          string | null
        >`coalesce(${players.username}, ${mail.senderName})`,
        title: mail.title,
        body: mail.body,
        hasAttachments: mail.hasAttachments,
        isFavorite: mail.isFavorite,
        isRead: sql<boolean>`${mail.readAt} is not null`,
        isClaimed: sql<boolean>`${mail.claimedAt} is not null`,
        createdAt: mail.createdAt,
      })
      .from(mail)
      .leftJoin(players, eq(mail.senderId, players.id))
      .where(and(...filters))
      .orderBy(desc(mail.createdAt), desc(mail.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = (hasMore ? rows.slice(0, limit) : rows).map(
      ({ body, ...row }) => ({ ...row, preview: mailPreview(body) }),
    );
    const last = page[page.length - 1];
    const nextCursor: MailCursor | null =
      hasMore && last
        ? { before: last.createdAt.toISOString(), beforeId: last.id }
        : null;

    return { mail: page, nextCursor };
  }

  async getMailDetail(
    recipientKingdomId: string,
    mailId: string,
    markRead = true,
  ) {
    const [row] = await this.db
      .select({
        id: mail.id,
        category: mail.category,
        senderId: mail.senderId,
        senderName: sql<
          string | null
        >`coalesce(${players.username}, ${mail.senderName})`,
        title: mail.title,
        body: mail.body,
        payload: mail.payload,
        hasAttachments: mail.hasAttachments,
        isFavorite: mail.isFavorite,
        readAt: mail.readAt,
        claimedAt: mail.claimedAt,
        expiresAt: mail.expiresAt,
        createdAt: mail.createdAt,
      })
      .from(mail)
      .leftJoin(players, eq(mail.senderId, players.id))
      .where(
        and(
          eq(mail.id, mailId),
          eq(mail.recipientKingdomId, recipientKingdomId),
          isNull(mail.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw new Error("MAIL_NOT_FOUND");

    const attachmentRows = await this.db
      .select({
        id: mailAttachments.id,
        itemId: mailAttachments.itemId,
        quantity: mailAttachments.quantity,
        key: items.key,
        name: items.name,
        iconKey: items.iconKey,
        rarity: items.rarity,
        effect: items.effect,
      })
      .from(mailAttachments)
      .innerJoin(items, eq(mailAttachments.itemId, items.id))
      .where(eq(mailAttachments.mailId, mailId));

    const attachments = attachmentRows.map(({ effect, ...rest }) => ({
      ...rest,
      amount: typeof effect?.amount === "number" ? effect.amount : null,
    }));

    if (markRead && !row.readAt) {
      const now = new Date();
      await this.db
        .update(mail)
        .set({ readAt: now, updatedAt: now })
        .where(eq(mail.id, mailId));
      row.readAt = now;
    }

    return { ...row, attachments };
  }

  async markRead(recipientKingdomId: string, mailIds: string[]) {
    if (mailIds.length === 0) return { updated: 0 };

    const now = new Date();
    const rows = await this.db
      .update(mail)
      .set({ readAt: now, updatedAt: now })
      .where(
        and(
          eq(mail.recipientKingdomId, recipientKingdomId),
          inArray(mail.id, mailIds),
          isNull(mail.readAt),
          isNull(mail.deletedAt),
        ),
      )
      .returning({ id: mail.id });

    return { updated: rows.length };
  }

  async getUnreadCount(recipientKingdomId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(mail)
      .where(
        and(
          eq(mail.recipientKingdomId, recipientKingdomId),
          isNull(mail.readAt),
          isNull(mail.deletedAt),
        ),
      );
    return row?.n ?? 0;
  }

  async claim(kingdomId: string, mailId: string) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [claimed] = await tx
        .update(mail)
        .set({
          claimedAt: now,
          readAt: sql`coalesce(${mail.readAt}, now())`,
          updatedAt: now,
        })
        .where(
          and(
            eq(mail.id, mailId),
            eq(mail.recipientKingdomId, kingdomId),
            isNull(mail.deletedAt),
            isNull(mail.claimedAt),
          ),
        )
        .returning({ id: mail.id, hasAttachments: mail.hasAttachments });

      if (!claimed) {
        const [exists] = await tx
          .select({ id: mail.id })
          .from(mail)
          .where(
            and(
              eq(mail.id, mailId),
              eq(mail.recipientKingdomId, kingdomId),
              isNull(mail.deletedAt),
            ),
          )
          .limit(1);
        throw new Error(exists ? "ALREADY_CLAIMED" : "MAIL_NOT_FOUND");
      }
      if (!claimed.hasAttachments) throw new Error("NO_ATTACHMENTS");

      const atts = await tx
        .select({
          itemId: mailAttachments.itemId,
          quantity: mailAttachments.quantity,
        })
        .from(mailAttachments)
        .where(eq(mailAttachments.mailId, mailId));
      if (atts.length === 0) throw new Error("NO_ATTACHMENTS");

      for (const a of atts) {
        await tx
          .insert(kingdomInventory)
          .values({ kingdomId, itemId: a.itemId, quantity: a.quantity })
          .onConflictDoUpdate({
            target: [kingdomInventory.kingdomId, kingdomInventory.itemId],
            set: {
              quantity: sql`${kingdomInventory.quantity} + ${a.quantity}`,
              updatedAt: now,
            },
          });
      }

      return { mailId, items: atts };
    });
  }

  async claimAttachment(kingdomId: string, attachmentId: string) {
    return this.db.transaction(async (tx) => {
      const now = new Date();

      const [att] = await tx
        .select({
          mailId: mailAttachments.mailId,
          itemId: mailAttachments.itemId,
          quantity: mailAttachments.quantity,
          recipientKingdomId: mail.recipientKingdomId,
          deletedAt: mail.deletedAt,
          claimedAt: mail.claimedAt,
        })
        .from(mailAttachments)
        .innerJoin(mail, eq(mailAttachments.mailId, mail.id))
        .where(eq(mailAttachments.id, attachmentId))
        .limit(1)
        .for("update");

      if (!att || att.deletedAt || att.recipientKingdomId !== kingdomId) {
        throw new Error("ATTACHMENT_NOT_FOUND");
      }
      if (att.claimedAt) throw new Error("ALREADY_CLAIMED");

      const deleted = await tx
        .delete(mailAttachments)
        .where(eq(mailAttachments.id, attachmentId))
        .returning({ id: mailAttachments.id });
      if (deleted.length === 0) throw new Error("ALREADY_CLAIMED");

      await tx
        .insert(kingdomInventory)
        .values({ kingdomId, itemId: att.itemId, quantity: att.quantity })
        .onConflictDoUpdate({
          target: [kingdomInventory.kingdomId, kingdomInventory.itemId],
          set: {
            quantity: sql`${kingdomInventory.quantity} + ${att.quantity}`,
            updatedAt: now,
          },
        });

      const [remaining] = await tx
        .select({ n: count() })
        .from(mailAttachments)
        .where(eq(mailAttachments.mailId, att.mailId));
      const mailFullyClaimed = (remaining?.n ?? 0) === 0;
      if (mailFullyClaimed) {
        await tx
          .update(mail)
          .set({ hasAttachments: false, claimedAt: now, updatedAt: now })
          .where(eq(mail.id, att.mailId));
      }

      return {
        attachmentId,
        mailId: att.mailId,
        itemId: att.itemId,
        quantity: att.quantity,
        mailFullyClaimed,
      };
    });
  }

  async claimAll(kingdomId: string, category?: MailCategory) {
    const filters = [
      eq(mail.recipientKingdomId, kingdomId),
      isNull(mail.deletedAt),
      isNull(mail.claimedAt),
      eq(mail.hasAttachments, true),
    ];
    if (category) filters.push(eq(mail.category, category));

    const candidates = await this.db
      .select({ id: mail.id })
      .from(mail)
      .where(and(...filters));

    const claimed: Array<Awaited<ReturnType<MailService["claim"]>>> = [];
    for (const c of candidates) {
      try {
        claimed.push(await this.claim(kingdomId, c.id));
      } catch (err: any) {
        if (err.message !== "ALREADY_CLAIMED") throw err;
      }
    }
    return { claimed };
  }

  async setFavorite(
    recipientKingdomId: string,
    mailId: string,
    isFavorite: boolean,
  ) {
    const now = new Date();
    const [row] = await this.db
      .update(mail)
      .set({ isFavorite, updatedAt: now })
      .where(
        and(
          eq(mail.id, mailId),
          eq(mail.recipientKingdomId, recipientKingdomId),
          isNull(mail.deletedAt),
        ),
      )
      .returning({ id: mail.id, isFavorite: mail.isFavorite });
    if (!row) throw new Error("MAIL_NOT_FOUND");
    return { mailId: row.id, isFavorite: row.isFavorite };
  }

  async deleteMail(recipientKingdomId: string, mailIds: string[]) {
    if (mailIds.length === 0) return { deleted: 0 };

    const [blocked] = await this.db
      .select({ n: count() })
      .from(mail)
      .where(
        and(
          eq(mail.recipientKingdomId, recipientKingdomId),
          inArray(mail.id, mailIds),
          isNull(mail.deletedAt),
          eq(mail.hasAttachments, true),
          isNull(mail.claimedAt),
        ),
      );
    if ((blocked?.n ?? 0) > 0) throw new Error("UNCLAIMED_ATTACHMENTS");

    const [favorited] = await this.db
      .select({ n: count() })
      .from(mail)
      .where(
        and(
          eq(mail.recipientKingdomId, recipientKingdomId),
          inArray(mail.id, mailIds),
          isNull(mail.deletedAt),
          eq(mail.isFavorite, true),
        ),
      );
    if ((favorited?.n ?? 0) > 0) throw new Error("FAVORITED");

    const now = new Date();
    const rows = await this.db
      .update(mail)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(mail.recipientKingdomId, recipientKingdomId),
          inArray(mail.id, mailIds),
          isNull(mail.deletedAt),
        ),
      )
      .returning({ id: mail.id });

    return { deleted: rows.length };
  }
}
