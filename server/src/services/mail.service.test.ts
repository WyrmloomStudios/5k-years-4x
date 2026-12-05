import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { kingdomInventory } from "../db/schema.js";
import { createItem, createKingdom, testDb } from "../test/db.js";
import { MAIL_PREVIEW_LENGTH, MailService } from "./mail.service.js";

const svc = new MailService(testDb);

async function send(input: Parameters<MailService["sendMail"]>[0]) {
  const row = await svc.sendMail(input);
  if (!row) throw new Error("sendMail returned nothing");
  return row;
}

describe("MailService", () => {
  let kingdomId: string;

  beforeEach(async () => {
    kingdomId = (await createKingdom()).id;
  });

  describe("getMail / sendMail", () => {
    it("returns sent mail with defaults", async () => {
      await send({ recipientKingdomId: kingdomId, title: "hi", body: "yo" });

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });

      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      expect(row.title).toBe("hi");
      expect(row.isFavorite).toBe(false);
      expect(row.isRead).toBe(false);
      expect(row.isClaimed).toBe(false);
      expect(row.preview).toBe("yo");
      expect("body" in row).toBe(false);
    });

    it("lists a short plain-text preview instead of the full body", async () => {
      const longLine = "x".repeat(400);
      await send({
        recipientKingdomId: kingdomId,
        body: `
<color=#7BD88F>Victory</color> against <b>Orcs</b>.
${longLine}`,
      });
      await send({ recipientKingdomId: kingdomId, body: longLine });

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      const previews = rows.map((row) => row.preview);

      expect(previews).toContain("Victory against Orcs.");
      const truncated = previews.find((preview) => preview.startsWith("x"))!;
      expect(truncated).toHaveLength(MAIL_PREVIEW_LENGTH);
      expect(truncated.endsWith("…")).toBe(true);
    });

    it("filters by category", async () => {
      await send({ recipientKingdomId: kingdomId, category: "war" });
      await send({ recipientKingdomId: kingdomId, category: "trade" });

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
        category: "war",
      });

      expect(rows).toHaveLength(1);
      expect(rows[0]!.category).toBe("war");
    });

    it("lists mail from the newest one the client holds onward", async () => {
      await send({ recipientKingdomId: kingdomId, title: "old" });
      await send({ recipientKingdomId: kingdomId, title: "held" });
      const { mail: held } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      const newest = held[0]!;
      const newerThan = { after: newest.createdAt.toISOString() };

      const nothingNew = await svc.getMail({
        recipientKingdomId: kingdomId,
        newerThan,
      });
      expect(nothingNew.mail.map((row) => row.title)).toEqual(["held"]);

      await send({ recipientKingdomId: kingdomId, title: "fresh" });
      const { mail: fresh } = await svc.getMail({
        recipientKingdomId: kingdomId,
        newerThan,
      });
      expect(fresh.map((row) => row.title)).toEqual(["fresh", "held"]);
    });

    it("paginates with a cursor and never overlaps pages", async () => {
      for (let i = 0; i < 3; i++) {
        await send({ recipientKingdomId: kingdomId, title: `m${i}` });
      }

      const first = await svc.getMail({
        recipientKingdomId: kingdomId,
        limit: 2,
      });
      expect(first.mail).toHaveLength(2);
      expect(first.nextCursor).not.toBeNull();

      const second = await svc.getMail({
        recipientKingdomId: kingdomId,
        limit: 2,
        cursor: first.nextCursor!,
      });
      expect(second.mail).toHaveLength(1);
      expect(second.nextCursor).toBeNull();

      const ids = new Set([...first.mail, ...second.mail].map((m) => m.id));
      expect(ids.size).toBe(3);
    });

    it("excludes other kingdoms' mail", async () => {
      const other = (await createKingdom()).id;
      await send({ recipientKingdomId: other, title: "secret" });

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      expect(rows).toHaveLength(0);
    });
  });

  describe("favorite", () => {
    it("setFavorite flags the mail and favorite=true filters to it", async () => {
      const a = await send({ recipientKingdomId: kingdomId, title: "a" });
      await send({ recipientKingdomId: kingdomId, title: "b" });

      await svc.setFavorite(kingdomId, a.id, true);

      const { mail: favs } = await svc.getMail({
        recipientKingdomId: kingdomId,
        favorite: true,
      });
      expect(favs).toHaveLength(1);
      expect(favs[0]!.id).toBe(a.id);
      expect(favs[0]!.isFavorite).toBe(true);
    });

    it("setFavorite can unfavorite", async () => {
      const m = await send({ recipientKingdomId: kingdomId });
      await svc.setFavorite(kingdomId, m.id, true);
      await svc.setFavorite(kingdomId, m.id, false);

      const { mail: favs } = await svc.getMail({
        recipientKingdomId: kingdomId,
        favorite: true,
      });
      expect(favs).toHaveLength(0);
    });

    it("throws MAIL_NOT_FOUND for another kingdom's mail", async () => {
      const other = (await createKingdom()).id;
      const m = await send({ recipientKingdomId: other });
      await expect(svc.setFavorite(kingdomId, m.id, true)).rejects.toThrow(
        "MAIL_NOT_FOUND",
      );
    });
  });

  describe("read state", () => {
    it("markRead reduces the unread count", async () => {
      const m = await send({ recipientKingdomId: kingdomId });
      expect(await svc.getUnreadCount(kingdomId)).toBe(1);

      const res = await svc.markRead(kingdomId, [m.id]);
      expect(res.updated).toBe(1);
      expect(await svc.getUnreadCount(kingdomId)).toBe(0);
    });

    it("getMailDetail marks the mail read", async () => {
      const m = await send({ recipientKingdomId: kingdomId });

      const detail = await svc.getMailDetail(kingdomId, m.id);

      expect(detail.readAt).not.toBeNull();
      expect(await svc.getUnreadCount(kingdomId)).toBe(0);
    });

    it("getMailDetail throws for another kingdom's mail", async () => {
      const other = (await createKingdom()).id;
      const m = await send({ recipientKingdomId: other });
      await expect(svc.getMailDetail(kingdomId, m.id)).rejects.toThrow(
        "MAIL_NOT_FOUND",
      );
    });
  });

  describe("deleteMail guards", () => {
    it("soft-deletes plain mail", async () => {
      const m = await send({ recipientKingdomId: kingdomId });

      const res = await svc.deleteMail(kingdomId, [m.id]);

      expect(res.deleted).toBe(1);
      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      expect(rows).toHaveLength(0);
    });

    it("blocks deleting favorited mail", async () => {
      const m = await send({ recipientKingdomId: kingdomId });
      await svc.setFavorite(kingdomId, m.id, true);

      await expect(svc.deleteMail(kingdomId, [m.id])).rejects.toThrow(
        "FAVORITED",
      );

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      expect(rows).toHaveLength(1);
    });

    it("blocks deleting mail with unclaimed attachments", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 2 }],
      });

      await expect(svc.deleteMail(kingdomId, [m.id])).rejects.toThrow(
        "UNCLAIMED_ATTACHMENTS",
      );
    });

    it("allows deleting once attachments are claimed", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 2 }],
      });
      await svc.claim(kingdomId, m.id);

      const res = await svc.deleteMail(kingdomId, [m.id]);
      expect(res.deleted).toBe(1);
    });

    it("rejects the whole batch if any mail is blocked", async () => {
      const plain = await send({ recipientKingdomId: kingdomId });
      const fav = await send({ recipientKingdomId: kingdomId });
      await svc.setFavorite(kingdomId, fav.id, true);

      await expect(
        svc.deleteMail(kingdomId, [plain.id, fav.id]),
      ).rejects.toThrow("FAVORITED");

      const { mail: rows } = await svc.getMail({
        recipientKingdomId: kingdomId,
      });
      expect(rows).toHaveLength(2);
    });
  });

  describe("claim", () => {
    it("grants attachment items to inventory and marks claimed", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 3 }],
      });

      const res = await svc.claim(kingdomId, m.id);
      expect(res.items).toHaveLength(1);

      const [inv] = await testDb
        .select()
        .from(kingdomInventory)
        .where(
          and(
            eq(kingdomInventory.kingdomId, kingdomId),
            eq(kingdomInventory.itemId, item.id),
          ),
        );
      expect(inv!.quantity).toBe(3);
    });

    it("throws ALREADY_CLAIMED on a second claim", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 1 }],
      });
      await svc.claim(kingdomId, m.id);

      await expect(svc.claim(kingdomId, m.id)).rejects.toThrow(
        "ALREADY_CLAIMED",
      );
    });

    it("throws NO_ATTACHMENTS for plain mail", async () => {
      const m = await send({ recipientKingdomId: kingdomId });
      await expect(svc.claim(kingdomId, m.id)).rejects.toThrow(
        "NO_ATTACHMENTS",
      );
    });

    it("claimAttachment grants one and fully-claims when it's the last", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 5 }],
      });
      const detail = await svc.getMailDetail(kingdomId, m.id, false);
      const attachmentId = detail.attachments[0]!.id;

      const res = await svc.claimAttachment(kingdomId, attachmentId);

      expect(res.quantity).toBe(5);
      expect(res.mailFullyClaimed).toBe(true);
    });

    async function heldQuantity(itemId: string) {
      const [inv] = await testDb
        .select()
        .from(kingdomInventory)
        .where(
          and(
            eq(kingdomInventory.kingdomId, kingdomId),
            eq(kingdomInventory.itemId, itemId),
          ),
        );
      return inv?.quantity ?? 0;
    }

    it("claimAttachment refuses attachments claim-all already paid", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 3 }],
      });
      await svc.claim(kingdomId, m.id);

      const detail = await svc.getMailDetail(kingdomId, m.id, false);
      const attachmentId = detail.attachments[0]!.id;

      await expect(
        svc.claimAttachment(kingdomId, attachmentId),
      ).rejects.toThrow("ALREADY_CLAIMED");
      expect(await heldQuantity(item.id)).toBe(3);
    });

    it("pays once when claim-all and claimAttachment race", async () => {
      const item = await createItem();
      const m = await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 3 }],
      });
      const detail = await svc.getMailDetail(kingdomId, m.id, false);
      const attachmentId = detail.attachments[0]!.id;

      await Promise.allSettled([
        svc.claim(kingdomId, m.id),
        svc.claimAttachment(kingdomId, attachmentId),
      ]);

      expect(await heldQuantity(item.id)).toBe(3);
    });

    it("claimAttachment throws for another kingdom's attachment", async () => {
      const other = (await createKingdom()).id;
      const item = await createItem();
      const m = await send({
        recipientKingdomId: other,
        attachments: [{ itemId: item.id, quantity: 1 }],
      });
      const detail = await svc.getMailDetail(other, m.id, false);
      const attachmentId = detail.attachments[0]!.id;

      await expect(
        svc.claimAttachment(kingdomId, attachmentId),
      ).rejects.toThrow("ATTACHMENT_NOT_FOUND");
    });

    it("claimAll claims every mail that has attachments", async () => {
      const item = await createItem();
      await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 1 }],
      });
      await send({
        recipientKingdomId: kingdomId,
        attachments: [{ itemId: item.id, quantity: 1 }],
      });

      const res = await svc.claimAll(kingdomId);

      expect(res.claimed).toHaveLength(2);
      const [inv] = await testDb
        .select()
        .from(kingdomInventory)
        .where(eq(kingdomInventory.kingdomId, kingdomId));
      expect(inv!.quantity).toBe(2);
    });
  });
});
