import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { allianceMembers, alliances, mail, Message } from "../db/schema.js";
import { ChatService } from "./chat.service.js";
import { createKingdom, createPlayer, testDb } from "../test/db.js";
import { TOP_NON_OFFICE_RANK } from "../db/seeds/alliance-ranks.seed.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  AllianceService,
  MAX_PENDING_APPLICATIONS_PER_PLAYER,
  type AllianceJoinType,
} from "./alliance.service.js";

const svc = new AllianceService(testDb);

let seq = 0;

async function foundAlliance(
  leaderPlayerId: string,
  joinType: AllianceJoinType = "application",
) {
  const n = ++seq;
  return await svc.createAlliance({
    leaderPlayerId,
    name: `Alliance ${n}`,
    tag: `T${n}`,
    description: "A test alliance.",
    language: "EN-US",
    joinType,
  });
}

async function rankOf(playerId: string) {
  const [row] = await testDb
    .select({ rank: allianceMembers.rank })
    .from(allianceMembers)
    .where(eq(allianceMembers.playerId, playerId))
    .limit(1);
  return row?.rank ?? null;
}

async function pendingInviteId(allianceId: string, playerId: string) {
  const invites = await svc.listInvitesForPlayer(playerId);
  const match = invites.find((invite) => invite.alliance.id === allianceId);
  if (!match) throw new Error("no pending invite");
  return match.requestId;
}

describe("AllianceService", () => {
  let leader: { id: string; username: string };

  beforeEach(async () => {
    leader = await createPlayer();
  });

  describe("createAlliance", () => {
    it("seats the creator as leader", async () => {
      const alliance = await foundAlliance(leader.id);

      expect(alliance.memberCount).toBe(1);
      expect(alliance.leaderPlayerId).toBe(leader.id);
      expect(await rankOf(leader.id)).toBe("leader");
    });

    it("refuses a player who already belongs to an alliance", async () => {
      await foundAlliance(leader.id);

      await expect(foundAlliance(leader.id)).rejects.toThrow(
        "ALREADY_IN_ALLIANCE",
      );
    });

    it("refuses a tag another alliance already holds", async () => {
      await svc.createAlliance({
        leaderPlayerId: leader.id,
        name: "First Alliance",
        tag: "DUPE",
        description: "d",
        language: "EN-US",
        joinType: "open",
      });

      const other = await createPlayer();
      await expect(
        svc.createAlliance({
          leaderPlayerId: other.id,
          name: "Second Alliance",
          tag: "dupe",
          description: "d",
          language: "EN-US",
          joinType: "open",
        }),
      ).rejects.toThrow("TAG_TAKEN");
    });
  });

  describe("joinAlliance", () => {
    it("takes walk-ins at r1 when the alliance is open", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const joiner = await createPlayer();

      const joined = await svc.joinAlliance({
        playerId: joiner.id,
        allianceId: alliance.id,
      });

      expect(joined.memberCount).toBe(2);
      expect(await rankOf(joiner.id)).toBe("r1");
    });

    it("turns walk-ins away from an application alliance", async () => {
      const alliance = await foundAlliance(leader.id, "application");
      const joiner = await createPlayer();

      await expect(
        svc.joinAlliance({ playerId: joiner.id, allianceId: alliance.id }),
      ).rejects.toThrow("APPLICATION_REQUIRED");
    });

    it("turns walk-ins away from an invite-only alliance", async () => {
      const alliance = await foundAlliance(leader.id, "invite_only");
      const joiner = await createPlayer();

      await expect(
        svc.joinAlliance({ playerId: joiner.id, allianceId: alliance.id }),
      ).rejects.toThrow("INVITE_REQUIRED");
    });

    it("lets a pending invite override the join type and resolves it", async () => {
      const alliance = await foundAlliance(leader.id, "invite_only");
      const invited = await createPlayer();
      await createKingdom(invited.id);

      await svc.invitePlayer({
        actorPlayerId: leader.id,
        targetPlayerId: invited.id,
      });
      await svc.joinAlliance({
        playerId: invited.id,
        allianceId: alliance.id,
      });

      expect(await rankOf(invited.id)).toBe("r1");
      expect(await svc.listInvitesForPlayer(invited.id)).toHaveLength(0);
    });

    it("refuses a player who already belongs to an alliance", async () => {
      await foundAlliance(leader.id, "open");
      const other = await createPlayer();
      const second = await foundAlliance(other.id, "open");

      await expect(
        svc.joinAlliance({ playerId: leader.id, allianceId: second.id }),
      ).rejects.toThrow("ALREADY_IN_ALLIANCE");
    });

    it("reports an unknown alliance", async () => {
      const joiner = await createPlayer();

      await expect(
        svc.joinAlliance({
          playerId: joiner.id,
          allianceId: "00000000-0000-0000-0000-000000000000",
        }),
      ).rejects.toThrow("ALLIANCE_NOT_FOUND");
    });
  });

  describe("invitePlayer", () => {
    it("mails the invited player an invite carrying the request id", async () => {
      const alliance = await foundAlliance(leader.id, "invite_only");
      const invited = await createPlayer();
      const kingdom = await createKingdom(invited.id);

      await svc.invitePlayer({
        actorPlayerId: leader.id,
        targetPlayerId: invited.id,
      });

      const [row] = await testDb
        .select()
        .from(mail)
        .where(eq(mail.recipientKingdomId, kingdom.id));

      expect(row?.category).toBe("alliance");
      expect(row?.senderName).toBe(leader.username);
      expect(row?.payload?.kind).toBe("alliance_invite");
      expect(row?.payload?.requestId).toBe(
        await pendingInviteId(alliance.id, invited.id),
      );
    });

    it("requires a rank that can invite", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const member = await createPlayer();
      await svc.joinAlliance({ playerId: member.id, allianceId: alliance.id });

      const outsider = await createPlayer();
      await expect(
        svc.invitePlayer({
          actorPlayerId: member.id,
          targetPlayerId: outsider.id,
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });

    it("refuses a target who already belongs to an alliance", async () => {
      await foundAlliance(leader.id, "invite_only");
      const other = await createPlayer();
      await foundAlliance(other.id, "open");

      await expect(
        svc.invitePlayer({
          actorPlayerId: leader.id,
          targetPlayerId: other.id,
        }),
      ).rejects.toThrow("TARGET_ALREADY_IN_ALLIANCE");
    });

    it("refuses a second pending invite for the same player", async () => {
      await foundAlliance(leader.id, "invite_only");
      const invited = await createPlayer();
      await createKingdom(invited.id);

      await svc.invitePlayer({
        actorPlayerId: leader.id,
        targetPlayerId: invited.id,
      });

      await expect(
        svc.invitePlayer({
          actorPlayerId: leader.id,
          targetPlayerId: invited.id,
        }),
      ).rejects.toThrow("REQUEST_PENDING");
    });
  });

  describe("invitePlayerByUsername", () => {
    it("resolves the username regardless of case", async () => {
      const alliance = await foundAlliance(leader.id, "invite_only");
      const invited = await createPlayer();
      await createKingdom(invited.id);

      await svc.invitePlayerByUsername({
        actorPlayerId: leader.id,
        username: invited.username.toUpperCase(),
      });

      expect(await pendingInviteId(alliance.id, invited.id)).toBeTruthy();
    });

    it("reports an unknown username", async () => {
      await foundAlliance(leader.id, "invite_only");

      await expect(
        svc.invitePlayerByUsername({
          actorPlayerId: leader.id,
          username: "nobody_at_all",
        }),
      ).rejects.toThrow("PLAYER_NOT_FOUND");
    });
  });

  describe("applyToAlliance", () => {
    it("records a pending application the alliance can list", async () => {
      const alliance = await foundAlliance(leader.id, "application");
      const applicant = await createPlayer();

      await svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: alliance.id,
        message: "  let me in  ",
      });

      const applications = await svc.listRequests(alliance.id, "application");
      expect(applications).toHaveLength(1);
      expect(applications[0]?.playerId).toBe(applicant.id);
      expect(applications[0]?.message).toBe("let me in");
    });

    it("refuses an open alliance, which needs no application", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const applicant = await createPlayer();

      await expect(
        svc.applyToAlliance({
          playerId: applicant.id,
          allianceId: alliance.id,
          message: "hi",
        }),
      ).rejects.toThrow("ALLIANCE_IS_OPEN");
    });
  });

  describe("respondToRequest", () => {
    it("adds the applicant when an officer accepts, and reports who joined", async () => {
      const alliance = await foundAlliance(leader.id, "application");
      const applicant = await createPlayer();
      await svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: alliance.id,
        message: "hi",
      });
      const [application] = await svc.listRequests(alliance.id, "application");

      const result = await svc.respondToRequest({
        actorPlayerId: leader.id,
        requestId: application!.id,
        accept: true,
      });

      expect(result.playerId).toBe(applicant.id);
      expect(result.allianceId).toBe(alliance.id);
      expect(await rankOf(applicant.id)).toBe("r1");
    });

    it("leaves the applicant out when an officer declines", async () => {
      const alliance = await foundAlliance(leader.id, "application");
      const applicant = await createPlayer();
      await svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: alliance.id,
        message: "hi",
      });
      const [application] = await svc.listRequests(alliance.id, "application");

      await svc.respondToRequest({
        actorPlayerId: leader.id,
        requestId: application!.id,
        accept: false,
      });

      expect(await rankOf(applicant.id)).toBeNull();
      expect(await svc.listRequests(alliance.id, "application")).toHaveLength(
        0,
      );
    });

    it("lets only the invited player answer their own invite", async () => {
      const alliance = await foundAlliance(leader.id, "invite_only");
      const invited = await createPlayer();
      await createKingdom(invited.id);
      await svc.invitePlayer({
        actorPlayerId: leader.id,
        targetPlayerId: invited.id,
      });
      const requestId = await pendingInviteId(alliance.id, invited.id);

      const meddler = await createPlayer();
      await expect(
        svc.respondToRequest({
          actorPlayerId: meddler.id,
          requestId,
          accept: true,
        }),
      ).rejects.toThrow("NOT_REQUEST_OWNER");
    });

    it("requires a rank that can invite to answer an application", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const member = await createPlayer();
      await svc.joinAlliance({ playerId: member.id, allianceId: alliance.id });

      const applicant = await createPlayer();
      await testDb
        .update(alliances)
        .set({ joinType: "application" })
        .where(eq(alliances.id, alliance.id));
      await svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: alliance.id,
        message: "hi",
      });
      const [application] = await svc.listRequests(alliance.id, "application");

      await expect(
        svc.respondToRequest({
          actorPlayerId: member.id,
          requestId: application!.id,
          accept: true,
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });
  });

  describe("setMemberRank", () => {
    async function allianceWithMembers(count: number) {
      const alliance = await foundAlliance(leader.id, "open");
      const members = [];
      for (let i = 0; i < count; i++) {
        const member = await createPlayer();
        await svc.joinAlliance({
          playerId: member.id,
          allianceId: alliance.id,
        });
        members.push(member);
      }
      return { alliance, members };
    }

    it("lets the leader hand out an office", async () => {
      const { members } = await allianceWithMembers(1);

      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "marshal",
      });

      expect(await rankOf(members[0]!.id)).toBe("marshal");
    });

    it("demotes the sitting holder when an office is reassigned", async () => {
      const { members } = await allianceWithMembers(2);
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "marshal",
      });

      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[1]!.id,
        rank: "marshal",
      });

      expect(await rankOf(members[0]!.id)).toBe("r4");
      expect(await rankOf(members[1]!.id)).toBe("marshal");
    });

    it("stops one office holder from touching another", async () => {
      const { members } = await allianceWithMembers(2);
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "marshal",
      });
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[1]!.id,
        rank: "diplomat",
      });

      await expect(
        svc.setMemberRank({
          actorPlayerId: members[0]!.id,
          targetPlayerId: members[1]!.id,
          rank: "r4",
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });

    it("stops a member from handing out a rank at or above their own", async () => {
      const { members } = await allianceWithMembers(2);
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "marshal",
      });

      await expect(
        svc.setMemberRank({
          actorPlayerId: members[0]!.id,
          targetPlayerId: members[1]!.id,
          rank: "chancellor",
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });

    it("refuses to change the caller's own rank", async () => {
      await allianceWithMembers(0);

      await expect(
        svc.setMemberRank({
          actorPlayerId: leader.id,
          targetPlayerId: leader.id,
          rank: "marshal",
        }),
      ).rejects.toThrow("CANNOT_CHANGE_OWN_RANK");
    });

    it("moves the alliance's leader pointer when leadership transfers", async () => {
      const { alliance, members } = await allianceWithMembers(1);

      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "leader",
      });

      const [row] = await testDb
        .select({ leaderPlayerId: alliances.leaderPlayerId })
        .from(alliances)
        .where(eq(alliances.id, alliance.id));

      expect(row?.leaderPlayerId).toBe(members[0]!.id);
      expect(await rankOf(members[0]!.id)).toBe("leader");
      expect(await rankOf(leader.id)).toBe("r4");
    });

    it("lets only the sitting leader transfer leadership", async () => {
      const { members } = await allianceWithMembers(2);
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: members[0]!.id,
        rank: "marshal",
      });

      await expect(
        svc.setMemberRank({
          actorPlayerId: members[0]!.id,
          targetPlayerId: members[1]!.id,
          rank: "leader",
        }),
      ).rejects.toThrow("NOT_LEADER");
    });
  });

  describe("leaveAlliance", () => {
    it("drops the member and frees them to join elsewhere", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const member = await createPlayer();
      await svc.joinAlliance({ playerId: member.id, allianceId: alliance.id });

      const removed = await svc.leaveAlliance({ playerId: member.id });

      expect(removed.reason).toBe("left");
      expect(removed.allianceId).toBe(alliance.id);
      expect(await rankOf(member.id)).toBeNull();
      expect(await svc.listMembers(alliance.id)).toHaveLength(1);
    });

    it("holds the leader until they hand the alliance over", async () => {
      await foundAlliance(leader.id, "open");

      await expect(svc.leaveAlliance({ playerId: leader.id })).rejects.toThrow(
        "LEADER_MUST_TRANSFER",
      );
    });

    it("refuses a player with no alliance", async () => {
      const drifter = await createPlayer();

      await expect(svc.leaveAlliance({ playerId: drifter.id })).rejects.toThrow(
        "NOT_IN_ALLIANCE",
      );
    });
  });

  describe("kickMember", () => {
    it("lets a rank that can kick remove someone below them", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const member = await createPlayer();
      await svc.joinAlliance({ playerId: member.id, allianceId: alliance.id });

      const removed = await svc.kickMember({
        actorPlayerId: leader.id,
        targetPlayerId: member.id,
      });

      expect(removed.reason).toBe("kicked");
      expect(await rankOf(member.id)).toBeNull();
    });

    it("requires a rank that can kick", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const bystander = await createPlayer();
      const victim = await createPlayer();
      await svc.joinAlliance({
        playerId: bystander.id,
        allianceId: alliance.id,
      });
      await svc.joinAlliance({ playerId: victim.id, allianceId: alliance.id });

      await expect(
        svc.kickMember({
          actorPlayerId: bystander.id,
          targetPlayerId: victim.id,
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });

    it("stops one office holder from kicking another", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const marshal = await createPlayer();
      const warlord = await createPlayer();
      await svc.joinAlliance({ playerId: marshal.id, allianceId: alliance.id });
      await svc.joinAlliance({ playerId: warlord.id, allianceId: alliance.id });
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: marshal.id,
        rank: "marshal",
      });
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: warlord.id,
        rank: "warlord",
      });

      await expect(
        svc.kickMember({
          actorPlayerId: marshal.id,
          targetPlayerId: warlord.id,
        }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    });

    it("refuses to kick the caller", async () => {
      await foundAlliance(leader.id, "open");

      await expect(
        svc.kickMember({
          actorPlayerId: leader.id,
          targetPlayerId: leader.id,
        }),
      ).rejects.toThrow("CANNOT_KICK_SELF");
    });

    it("refuses a target in a different alliance", async () => {
      await foundAlliance(leader.id, "open");
      const stranger = await createPlayer();
      await foundAlliance(stranger.id, "open");

      await expect(
        svc.kickMember({
          actorPlayerId: leader.id,
          targetPlayerId: stranger.id,
        }),
      ).rejects.toThrow("TARGET_NOT_IN_ALLIANCE");
    });
  });

  describe("listMembers", () => {
    it("orders the leader first, then offices, then numbered ranks", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const officer = await createPlayer();
      const grunt = await createPlayer();
      await svc.joinAlliance({ playerId: officer.id, allianceId: alliance.id });
      await svc.joinAlliance({ playerId: grunt.id, allianceId: alliance.id });
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: officer.id,
        rank: "chancellor",
      });

      const members = await svc.listMembers(alliance.id);

      expect(members.map((member) => member.rank)).toEqual([
        "leader",
        "chancellor",
        "r1",
      ]);
      expect(members[0]?.rankName).toBe("Leader");
      expect(members[0]?.level).toBe(6);
      expect(members[1]?.isOffice).toBe(true);
    });

    it("reports each member's kingdom power, and zero without a kingdom", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      await createKingdom(leader.id, { totalPower: 4200 });
      const powerless = await createPlayer();
      await svc.joinAlliance({
        playerId: powerless.id,
        allianceId: alliance.id,
      });

      const members = await svc.listMembers(alliance.id);

      expect(members.find((member) => member.playerId === leader.id)?.power).toBe(4200);
      expect(members.find((member) => member.playerId === powerless.id)?.power).toBe(0);
    });
  });

  describe("addMember", () => {
    it("refuses to seat a player who already belongs to an alliance", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const other = await createPlayer();
      const second = await foundAlliance(other.id, "open");

      await expect(
        svc.addMember({ allianceId: second.id, playerId: leader.id }),
      ).rejects.toThrow("ALREADY_IN_ALLIANCE");

      const [seated] = await testDb
        .select({ allianceId: allianceMembers.allianceId })
        .from(allianceMembers)
        .where(
          and(
            eq(allianceMembers.playerId, leader.id),
            eq(allianceMembers.allianceId, alliance.id),
          ),
        );
      expect(seated?.allianceId).toBe(alliance.id);
    });
  });
  describe("member push notifications", () => {
    const joined = vi.spyOn(roomRegistry, "sendAllianceMemberJoined");
    const rankChanged = vi.spyOn(roomRegistry, "sendAllianceMemberRankChanged");

    beforeEach(() => {
      joined.mockClear();
      rankChanged.mockClear();
    });

    afterAll(() => {
      joined.mockRestore();
      rankChanged.mockRestore();
    });

    it("pushes a joined member carrying their real kingdom power", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const joiner = await createPlayer();
      await createKingdom(joiner.id, { totalPower: 4242 });

      await svc.joinAlliance({ playerId: joiner.id, allianceId: alliance.id });

      expect(joined).toHaveBeenCalledTimes(1);
      const [allianceId, member] = joined.mock.calls[0]!;
      expect(allianceId).toBe(alliance.id);
      expect(member.playerId).toBe(joiner.id);
      expect(member.power).toBe(4242);
      expect(member.rank).toBe("r1");
    });

    it("pushes both the promoted member and the displaced office holder", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const first = await createPlayer();
      const second = await createPlayer();
      await svc.joinAlliance({ playerId: first.id, allianceId: alliance.id });
      await svc.joinAlliance({ playerId: second.id, allianceId: alliance.id });
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: first.id,
        rank: "marshal",
      });
      rankChanged.mockClear();

      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: second.id,
        rank: "marshal",
      });

      const pushed = rankChanged.mock.calls.map(([, member]) => [
        member.playerId,
        member.rank,
      ]);
      expect(pushed).toHaveLength(2);
      expect(pushed).toContainEqual([second.id, "marshal"]);
      expect(pushed).toContainEqual([first.id, TOP_NON_OFFICE_RANK]);
    });

    it("pushes both sides of a leadership transfer", async () => {
      const alliance = await foundAlliance(leader.id, "open");
      const heir = await createPlayer();
      await svc.joinAlliance({ playerId: heir.id, allianceId: alliance.id });
      rankChanged.mockClear();

      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: heir.id,
        rank: "leader",
      });

      const pushed = rankChanged.mock.calls.map(([, member]) => [
        member.playerId,
        member.rank,
      ]);
      expect(pushed).toHaveLength(2);
      expect(pushed).toContainEqual([heir.id, "leader"]);
      expect(pushed).toContainEqual([leader.id, TOP_NON_OFFICE_RANK]);
    });
  });
});

describe("AllianceService core loop additions", () => {
  it("lists alliances by member count with a name or tag search", async () => {
    const leaderA = await createPlayer();
    const leaderB = await createPlayer();
    const big = await foundAlliance(leaderA.id, "open");
    const small = await foundAlliance(leaderB.id, "open");
    const joiner = await createPlayer();
    await svc.joinAlliance({ playerId: joiner.id, allianceId: big.id });

    const all = await svc.listAlliances();
    expect(all.map((alliance) => alliance.id)).toEqual([big.id, small.id]);
    expect(all[0]!.memberCount).toBe(2);

    const byTag = await svc.listAlliances({ query: small.tag.toLowerCase() });
    expect(byTag.map((alliance) => alliance.id)).toEqual([small.id]);
  });

  it("resolves a request only once, whichever answer lands second loses", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id);
    const applicant = await createPlayer();
    await svc.applyToAlliance({
      playerId: applicant.id,
      allianceId: alliance.id,
      message: "hi",
    });
    const [request] = await svc.listRequests(alliance.id, "application");

    await svc.respondToRequest({
      actorPlayerId: leader.id,
      requestId: request!.id,
      accept: true,
    });
    await expect(
      svc.respondToRequest({
        actorPlayerId: leader.id,
        requestId: request!.id,
        accept: false,
      }),
    ).rejects.toThrow("REQUEST_NOT_FOUND");
    expect(await rankOf(applicant.id)).toBe("r1");
  });

  it("declines a joiner's other pending applications and invites", async () => {
    const leaderA = await createPlayer();
    const leaderB = await createPlayer();
    const first = await foundAlliance(leaderA.id);
    const second = await foundAlliance(leaderB.id, "open");
    const player = await createPlayer();
    await svc.applyToAlliance({
      playerId: player.id,
      allianceId: first.id,
      message: "",
    });

    await svc.joinAlliance({ playerId: player.id, allianceId: second.id });

    expect(await svc.listRequests(first.id, "application")).toHaveLength(0);
  });

  it("disbands only for the leader and tells every member", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "open");
    const member = await createPlayer();
    await svc.joinAlliance({ playerId: member.id, allianceId: alliance.id });
    const removed = vi.spyOn(roomRegistry, "sendAllianceMemberRemoved");

    await expect(
      svc.disbandAlliance({ actorPlayerId: member.id }),
    ).rejects.toThrow("NOT_LEADER");

    const result = await svc.disbandAlliance({ actorPlayerId: leader.id });
    expect(result.memberPlayerIds.sort()).toEqual([leader.id, member.id].sort());
    expect(removed).toHaveBeenCalledTimes(2);
    expect(removed).toHaveBeenCalledWith(alliance.id, member.id, "disbanded");
    expect(await rankOf(leader.id)).toBeNull();
    expect(await svc.getAllianceForPlayer(member.id)).toBeNull();
    expect(await svc.listAlliances()).toHaveLength(0);
    removed.mockRestore();
  });
});

describe("AllianceService hardening", () => {
  it("refuses applications to an invite-only alliance", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "invite_only");
    const outsider = await createPlayer();

    await expect(
      svc.applyToAlliance({ playerId: outsider.id, allianceId: alliance.id, message: "" }),
    ).rejects.toThrow("INVITE_REQUIRED");
    await expect(
      svc.joinAlliance({ playerId: outsider.id, allianceId: alliance.id }),
    ).rejects.toThrow("INVITE_REQUIRED");
    expect(await rankOf(outsider.id)).toBeNull();
  });

  it("caps how many applications one player may keep open", async () => {
    const applicant = await createPlayer();
    const targets = [];
    for (let count = 0; count <= MAX_PENDING_APPLICATIONS_PER_PLAYER; count++) {
      const leader = await createPlayer();
      targets.push(await foundAlliance(leader.id));
    }

    for (let count = 0; count < MAX_PENDING_APPLICATIONS_PER_PLAYER; count++) {
      await svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: targets[count]!.id,
        message: "",
      });
    }
    await expect(
      svc.applyToAlliance({
        playerId: applicant.id,
        allianceId: targets[MAX_PENDING_APPLICATIONS_PER_PLAYER]!.id,
        message: "",
      }),
    ).rejects.toThrow("TOO_MANY_APPLICATIONS");
  });

  it("never lets an applicant answer their own application", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id);
    const applicant = await createPlayer();
    await svc.applyToAlliance({ playerId: applicant.id, allianceId: alliance.id, message: "" });
    const [request] = await svc.listRequests(alliance.id, "application");

    await expect(
      svc.respondToRequest({ actorPlayerId: applicant.id, requestId: request!.id, accept: true }),
    ).rejects.toThrow("NOT_IN_ALLIANCE");
    expect(await rankOf(applicant.id)).toBeNull();
  });

  it("never lets a stranger answer someone else's invite", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id);
    const invitee = await createPlayer();
    await svc.invitePlayer({ actorPlayerId: leader.id, targetPlayerId: invitee.id });
    const requestId = await pendingInviteId(alliance.id, invitee.id);
    const stranger = await createPlayer();

    await expect(
      svc.respondToRequest({ actorPlayerId: stranger.id, requestId, accept: true }),
    ).rejects.toThrow("NOT_REQUEST_OWNER");
    expect(await rankOf(invitee.id)).toBeNull();
    expect(await rankOf(stranger.id)).toBeNull();
  });
});

describe("AllianceService compare-and-set writes", () => {
  it("refuses a kick whose target was promoted after the check", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "open");
    const target = await createPlayer();
    await svc.joinAlliance({ playerId: target.id, allianceId: alliance.id });

    const realFind = (svc as any).findMembership.bind(svc);
    const stale = vi
      .spyOn(svc as any, "findMembership")
      .mockImplementation(async (playerId: unknown) => {
        const row = await realFind(playerId);
        if (playerId === target.id && row) return { ...row, rank: "r1" };
        return row;
      });
    try {
      await svc.setMemberRank({
        actorPlayerId: leader.id,
        targetPlayerId: target.id,
        rank: "leader",
      });
      stale.mockRestore();
      vi.spyOn(svc as any, "findMembership").mockImplementation(
        async (playerId: unknown) => {
          const row = await realFind(playerId);
          if (playerId === leader.id && row) return { ...row, rank: "leader" };
          if (playerId === target.id && row) return { ...row, rank: "r1" };
          return row;
        },
      );

      await expect(
        svc.kickMember({ actorPlayerId: leader.id, targetPlayerId: target.id }),
      ).rejects.toThrow("MEMBER_CHANGED");
    } finally {
      vi.restoreAllMocks();
    }
    expect(await rankOf(target.id)).toBe("leader");
  });

  it("refuses a transfer from someone who stopped being the leader", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "open");
    const heir = await createPlayer();
    const other = await createPlayer();
    await svc.joinAlliance({ playerId: heir.id, allianceId: alliance.id });
    await svc.joinAlliance({ playerId: other.id, allianceId: alliance.id });

    const realFind = (svc as any).findMembership.bind(svc);
    await svc.setMemberRank({ actorPlayerId: leader.id, targetPlayerId: heir.id, rank: "leader" });
    vi.spyOn(svc as any, "findMembership").mockImplementation(
      async (playerId: unknown) => {
        const row = await realFind(playerId);
        if (playerId === leader.id && row) return { ...row, rank: "leader" };
        return row;
      },
    );
    try {
      await expect(
        svc.setMemberRank({ actorPlayerId: leader.id, targetPlayerId: other.id, rank: "leader" }),
      ).rejects.toThrow("NOT_LEADER");
    } finally {
      vi.restoreAllMocks();
    }
    expect(await rankOf(heir.id)).toBe("leader");
    expect(await rankOf(other.id)).toBe("r1");
  });

  it("refuses an application answer from an officer demoted meanwhile", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id);
    const officer = await createPlayer();
    await svc.invitePlayer({ actorPlayerId: leader.id, targetPlayerId: officer.id });
    await svc.joinAlliance({ playerId: officer.id, allianceId: alliance.id });
    await svc.setMemberRank({ actorPlayerId: leader.id, targetPlayerId: officer.id, rank: "r4" });
    const applicant = await createPlayer();
    await svc.applyToAlliance({ playerId: applicant.id, allianceId: alliance.id, message: "" });
    const [request] = await svc.listRequests(alliance.id, "application");

    const realFind = (svc as any).findMembership.bind(svc);
    await svc.setMemberRank({ actorPlayerId: leader.id, targetPlayerId: officer.id, rank: "r1" });
    vi.spyOn(svc as any, "findMembership").mockImplementation(
      async (playerId: unknown) => {
        const row = await realFind(playerId);
        if (playerId === officer.id && row) return { ...row, rank: "r4" };
        return row;
      },
    );
    try {
      await expect(
        svc.respondToRequest({ actorPlayerId: officer.id, requestId: request!.id, accept: true }),
      ).rejects.toThrow("INSUFFICIENT_RANK");
    } finally {
      vi.restoreAllMocks();
    }
    expect(await rankOf(applicant.id)).toBeNull();
    expect(await svc.listRequests(alliance.id, "application")).toHaveLength(1);
  });

  it("disbands even when alliance chat references the alliance", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "open");
    const chat = new ChatService(testDb);
    const sent = await chat.sendMessage({
      senderId: leader.id,
      channel: "alliance",
      content: "hello",
      sentToAllianceId: alliance.id,
    });
    expect(sent.sentToAllianceId).toBe(alliance.id);

    await svc.disbandAlliance({ actorPlayerId: leader.id });

    expect(await svc.listAlliances()).toHaveLength(0);
    const [row] = await testDb
      .select({ sentToAllianceId: Message.sentToAllianceId })
      .from(Message)
      .where(eq(Message.id, sent.id));
    expect(row!.sentToAllianceId).toBeNull();
  });

  it("ignores a supplied alliance id on non-alliance channels", async () => {
    const leader = await createPlayer();
    const alliance = await foundAlliance(leader.id, "open");
    const outsider = await createPlayer();
    const chat = new ChatService(testDb);

    const sent = await chat.sendMessage({
      senderId: outsider.id,
      channel: "kingdom",
      content: "x",
      sentToAllianceId: alliance.id,
    });
    expect(sent.sentToAllianceId).toBeNull();
  });

  it("founding an alliance declines the founder's pending applications", async () => {
    const leaderA = await createPlayer();
    const alliance = await foundAlliance(leaderA.id);
    const founder = await createPlayer();
    await svc.applyToAlliance({ playerId: founder.id, allianceId: alliance.id, message: "" });

    await foundAlliance(founder.id, "open");

    expect(await svc.listRequests(alliance.id, "application")).toHaveLength(0);
  });
});
