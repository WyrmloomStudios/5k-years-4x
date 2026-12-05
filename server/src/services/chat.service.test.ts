import { beforeEach, describe, expect, it } from "vitest";
import { createPlayer, testDb } from "../test/db.js";
import { AllianceService } from "./alliance.service.js";
import { ChatService } from "./chat.service.js";

const svc = new ChatService(testDb);
const alliances = new AllianceService(testDb);

let allianceSeq = 0;

async function foundAlliance(leaderPlayerId: string) {
  const n = ++allianceSeq;
  return await alliances.createAlliance({
    leaderPlayerId,
    name: `Chat Alliance ${n}`,
    tag: `C${n}`,
    description: "A test alliance.",
    language: "EN-US",
    joinType: "open",
  });
}

describe("ChatService", () => {
  let sender: string;

  beforeEach(async () => {
    sender = (await createPlayer()).id;
  });

  describe("sendMessage", () => {
    it("sends a kingdom message tagged with the sender's username", async () => {
      const msg = await svc.sendMessage({
        senderId: sender,
        channel: "kingdom",
        content: "gg",
      });
      expect(msg.content).toBe("gg");
      expect(msg.senderUsername).not.toBe("");
    });

    it("tags the message with the sender's alliance tag", async () => {
      const alliance = await foundAlliance(sender);

      const msg = await svc.sendMessage({
        senderId: sender,
        channel: "kingdom",
        content: "gg",
      });
      expect(msg.senderAllianceTag).toBe(alliance.tag);
    });

    it("leaves the alliance tag null for an unaffiliated sender", async () => {
      const msg = await svc.sendMessage({
        senderId: sender,
        channel: "kingdom",
        content: "gg",
      });
      expect(msg.senderAllianceTag).toBeNull();
    });

    it("trusts a caller-supplied alliance tag without a lookup", async () => {
      const msg = await svc.sendMessage({
        senderId: sender,
        channel: "kingdom",
        content: "gg",
        senderUsername: "cached",
        senderAllianceTag: "CACHE",
      });
      expect(msg.senderUsername).toBe("cached");
      expect(msg.senderAllianceTag).toBe("CACHE");
    });

    it("requires a recipient for player DMs", async () => {
      await expect(
        svc.sendMessage({ senderId: sender, channel: "player", content: "hi" }),
      ).rejects.toThrow("RECIPIENT_REQUIRED");
    });

    it("requires an alliance id for alliance messages", async () => {
      await expect(
        svc.sendMessage({
          senderId: sender,
          channel: "alliance",
          content: "hi",
        }),
      ).rejects.toThrow("ALLIANCE_REQUIRED");
    });

    it("rejects the unimplemented group channel", async () => {
      await expect(
        svc.sendMessage({ senderId: sender, channel: "group", content: "hi" }),
      ).rejects.toThrow("GROUP_NOT_IMPLEMENTED");
    });
  });

  describe("getRecentMessages", () => {
    it("returns both directions of a DM thread", async () => {
      const other = (await createPlayer()).id;
      await svc.sendMessage({
        senderId: sender,
        channel: "player",
        content: "first",
        sentToId: other,
      });
      await svc.sendMessage({
        senderId: other,
        channel: "player",
        content: "second",
        sentToId: sender,
      });

      const thread = await svc.getRecentMessages({
        channel: "player",
        playerA: sender,
        playerB: other,
      });
      expect(thread.map((m) => m.content).sort()).toEqual(["first", "second"]);
    });

    it("carries the sender's alliance tag into history", async () => {
      const alliance = await foundAlliance(sender);
      await svc.sendMessage({
        senderId: sender,
        channel: "kingdom",
        content: "history",
      });

      const recent = await svc.getRecentMessages({ channel: "kingdom" });
      const match = recent.find((m) => m.content === "history");
      expect(match?.senderAllianceTag).toBe(alliance.tag);
    });

    it("excludes a third party's DMs", async () => {
      const other = (await createPlayer()).id;
      const stranger = (await createPlayer()).id;
      await svc.sendMessage({
        senderId: sender,
        channel: "player",
        content: "private",
        sentToId: other,
      });
      await svc.sendMessage({
        senderId: stranger,
        channel: "player",
        content: "noise",
        sentToId: sender,
      });

      const thread = await svc.getRecentMessages({
        channel: "player",
        playerA: sender,
        playerB: other,
      });
      expect(thread.map((m) => m.content)).toEqual(["private"]);
    });

    it("requires participants for a player scope", async () => {
      await expect(
        svc.getRecentMessages({ channel: "player", playerA: sender }),
      ).rejects.toThrow("PARTICIPANTS_REQUIRED");
    });

    it("requires an alliance id for an alliance scope", async () => {
      await expect(
        svc.getRecentMessages({ channel: "alliance" }),
      ).rejects.toThrow("ALLIANCE_REQUIRED");
    });
  });
});
