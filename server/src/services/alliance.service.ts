import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  allianceJoinTypeEnum,
  allianceMembers,
  allianceRequestKindEnum,
  allianceRequests,
  alliances,
  kingdoms,
  Message,
  players,
  targetLanguageEnum,
} from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import { kingdomIdOfPlayer } from "./alliance-relations.js";
import { syncKingdomAlliance } from "./battle.service.js";
import { MailService } from "./mail.service.js";
import { AllianceBuildingService } from "./alliance-building.service.js";
import {
  getRankDefinition,
  TOP_NON_OFFICE_RANK,
  type AllianceRank,
} from "../db/seeds/alliance-ranks.seed.js";

export type AllianceJoinType = (typeof allianceJoinTypeEnum.enumValues)[number];
export type AllianceLanguage = (typeof targetLanguageEnum.enumValues)[number];

export interface CreateAllianceInput {
  leaderPlayerId: string;
  name: string;
  tag: string;
  description: string;
  language: AllianceLanguage;
  joinType: AllianceJoinType;
}

export interface AllianceMemberSummary {
  playerId: string;
  username: string;
  power: number;
  rank: AllianceRank;
  rankName: string;
  level: number;
  isOffice: boolean;
  joinedAt: Date;
}

export interface AddMemberInput {
  allianceId: string;
  playerId: string;
  rank?: AllianceRank;
}

export type AllianceRequestKind =
  (typeof allianceRequestKindEnum.enumValues)[number];

export interface AllianceRequestSummary {
  id: string;
  allianceId: string;
  playerId: string;
  username: string;
  kind: AllianceRequestKind;
  message: string;
  createdAt: Date;
}

export interface InvitePlayerInput {
  actorPlayerId: string;
  targetPlayerId: string;
}

export interface AllianceInviteSummary {
  requestId: string;
  createdAt: Date;
  alliance: AllianceSummary;
}

export interface InviteByUsernameInput {
  actorPlayerId: string;
  username: string;
}

export interface ApplyToAllianceInput {
  playerId: string;
  allianceId: string;
  message: string;
}

export interface RespondToRequestInput {
  actorPlayerId: string;
  requestId: string;
  accept: boolean;
}

export type MemberRemovalReason = "left" | "kicked" | "disbanded";

export interface LeaveAllianceInput {
  playerId: string;
}

export interface KickMemberInput {
  actorPlayerId: string;
  targetPlayerId: string;
}

export interface RemovedMemberResult {
  allianceId: string;
  playerId: string;
  reason: MemberRemovalReason;
}

export interface RespondToRequestResult {
  kind: AllianceRequestKind;
  allianceId: string;
  playerId: string;
  accepted: boolean;
}

export interface JoinAllianceInput {
  playerId: string;
  allianceId: string;
}

export interface SetMemberRankInput {
  actorPlayerId: string;
  targetPlayerId: string;
  rank: AllianceRank;
}

export interface ListAlliancesInput {
  query?: string | undefined;
  limit?: number | undefined;
}

export interface DisbandAllianceInput {
  actorPlayerId: string;
}

export interface DisbandedAllianceResult {
  allianceId: string;
  memberPlayerIds: string[];
}

export interface MembershipSummary {
  allianceId: string;
  rank: AllianceRank;
}

export interface AllianceSummary {
  id: string;
  name: string;
  tag: string;
  description: string;
  language: AllianceLanguage;
  joinType: AllianceJoinType;
  leaderPlayerId: string;
  memberCount: number;
  createdAt: Date;
}

export const MAX_PENDING_APPLICATIONS_PER_PLAYER = 5;
export const MAX_PENDING_INVITES_PER_ALLIANCE = 50;

const UNIQUE_VIOLATIONS: Record<string, string> = {
  alliances_tag_idx: "TAG_TAKEN",
  alliances_name_idx: "NAME_TAKEN",
  alliance_members_player_idx: "ALREADY_IN_ALLIANCE",
  alliance_members_office_idx: "OFFICE_TAKEN",
  alliance_requests_pending_idx: "REQUEST_PENDING",
};

function asAllianceError(err: any): Error {
  const code = err?.code ?? err?.cause?.code;
  if (code !== "23505") return err;

  const constraint = err?.constraint ?? err?.cause?.constraint ?? "";
  return new Error(UNIQUE_VIOLATIONS[constraint] ?? "ALLIANCE_TAKEN");
}

type AllianceWriter = Pick<DB, "insert" | "update" | "delete">;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

interface MembershipRow {
  playerId: string;
  username: string;
  allianceId: string;
  rank: AllianceRank;
  joinedAt: Date;
}

export class AllianceService {
  constructor(private readonly db: DB) {}

  async createAlliance(input: CreateAllianceInput): Promise<AllianceSummary> {
    const name = input.name.trim();
    const tag = input.tag.trim().toUpperCase();
    const description = input.description.trim();

    const membership = await this.db.query.allianceMembers.findFirst({
      where: eq(allianceMembers.playerId, input.leaderPlayerId),
      columns: { allianceId: true },
    });
    if (membership) throw new Error("ALREADY_IN_ALLIANCE");

    const takenTag = await this.db.query.alliances.findFirst({
      where: eq(alliances.tag, tag),
      columns: { id: true },
    });
    if (takenTag) throw new Error("TAG_TAKEN");

    const takenName = await this.db.query.alliances.findFirst({
      where: sql`lower(${alliances.name}) = lower(${name})`,
      columns: { id: true },
    });
    if (takenName) throw new Error("NAME_TAKEN");

    try {
      const created = await this.db.transaction(async (tx) => {
        const [alliance] = await tx
          .insert(alliances)
          .values({
            name,
            tag,
            description,
            language: input.language,
            joinType: input.joinType,
            leaderPlayerId: input.leaderPlayerId,
          })
          .returning();

        if (!alliance) throw new Error("ALLIANCE_INSERT_FAILED");

        await this.addMember(
          {
            allianceId: alliance.id,
            playerId: input.leaderPlayerId,
            rank: "leader",
          },
          tx,
        );
        await this.declinePendingRequestsOf(tx, input.leaderPlayerId);

        return { ...alliance, memberCount: 1 };
      });
      await this.syncBattles(input.leaderPlayerId, created.id);
      return created;
    } catch (err: any) {
      throw asAllianceError(err);
    }
  }

  async addMember(
    input: AddMemberInput,
    executor: AllianceWriter = this.db,
  ): Promise<void> {
    try {
      await executor.insert(allianceMembers).values({
        allianceId: input.allianceId,
        playerId: input.playerId,
        rank: input.rank ?? "r1",
      });
    } catch (err: any) {
      throw asAllianceError(err);
    }
  }

  async joinAlliance(input: JoinAllianceInput): Promise<AllianceSummary> {
    const alliance = await this.db.query.alliances.findFirst({
      where: eq(alliances.id, input.allianceId),
    });
    if (!alliance) throw new Error("ALLIANCE_NOT_FOUND");

    const invite = await this.findPendingRequest(
      alliance.id,
      input.playerId,
      "invite",
    );
    if (!invite && alliance.joinType !== "open") {
      throw new Error(
        alliance.joinType === "invite_only"
          ? "INVITE_REQUIRED"
          : "APPLICATION_REQUIRED",
      );
    }

    await this.db.transaction(async (tx) => {
      await this.addMember(
        { allianceId: alliance.id, playerId: input.playerId },
        tx,
      );
      if (invite) {
        const resolved = await this.resolveRequest(
          tx,
          invite.id,
          "accepted",
          input.playerId,
        );
        if (!resolved && alliance.joinType !== "open") {
          throw new Error("INVITE_REQUIRED");
        }
      }
      await this.declinePendingRequestsOf(tx, input.playerId);
    });

    await this.syncBattles(input.playerId, alliance.id);
    await this.pushMemberUpdate(alliance.id, input.playerId, "joined");

    return { ...alliance, memberCount: await this.countMembers(alliance.id) };
  }

  async listAlliances(input: ListAlliancesInput = {}): Promise<AllianceSummary[]> {
    const query = input.query?.trim() ?? "";
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
    const pattern = `%${query.replace(/[%_]/g, "")}%`;
    const memberCount = sql<number>`count(${allianceMembers.playerId})::int`;
    const rows = await this.db
      .select({
        id: alliances.id,
        name: alliances.name,
        tag: alliances.tag,
        description: alliances.description,
        language: alliances.language,
        joinType: alliances.joinType,
        leaderPlayerId: alliances.leaderPlayerId,
        createdAt: alliances.createdAt,
        memberCount,
      })
      .from(alliances)
      .leftJoin(allianceMembers, eq(allianceMembers.allianceId, alliances.id))
      .where(
        query.length > 0
          ? or(ilike(alliances.name, pattern), ilike(alliances.tag, pattern))
          : undefined,
      )
      .groupBy(alliances.id)
      .orderBy(desc(memberCount), alliances.name)
      .limit(limit);
    return rows;
  }

  async membershipOf(playerId: string): Promise<MembershipSummary | null> {
    const member = await this.findMembership(playerId);
    return member ? { allianceId: member.allianceId, rank: member.rank } : null;
  }

  async disbandAlliance(
    input: DisbandAllianceInput,
  ): Promise<DisbandedAllianceResult> {
    const actor = await this.findMembership(input.actorPlayerId);
    if (!actor) throw new Error("NOT_IN_ALLIANCE");
    if (actor.rank !== "leader") throw new Error("NOT_LEADER");

    const buildingService = new AllianceBuildingService(this.db);
    const doomedBuildingIds = await buildingService.evictAlliance(
      actor.allianceId,
    );
    const memberPlayerIds = await this.db.transaction(async (tx) => {
      const members = await tx
        .select({ playerId: allianceMembers.playerId })
        .from(allianceMembers)
        .where(eq(allianceMembers.allianceId, actor.allianceId))
        .for("update");
      await tx
        .update(Message)
        .set({ sentToAllianceId: null })
        .where(eq(Message.sentToAllianceId, actor.allianceId));
      const [deleted] = await tx
        .delete(alliances)
        .where(
          and(
            eq(alliances.id, actor.allianceId),
            eq(alliances.leaderPlayerId, input.actorPlayerId),
          ),
        )
        .returning({ id: alliances.id });
      if (!deleted) throw new Error("NOT_LEADER");
      return members.map((member) => member.playerId);
    });

    for (const playerId of memberPlayerIds) {
      roomRegistry.sendAllianceMemberRemoved(
        actor.allianceId,
        playerId,
        "disbanded",
      );
    }
    for (const playerId of memberPlayerIds) {
      await this.syncBattles(playerId, null);
    }
    buildingService.announceRemoved(doomedBuildingIds);

    return { allianceId: actor.allianceId, memberPlayerIds };
  }

  async invitePlayer(input: InvitePlayerInput): Promise<void> {
    const actor = await this.findMembership(input.actorPlayerId);
    if (!actor) throw new Error("NOT_IN_ALLIANCE");
    if (!getRankDefinition(actor.rank).canInvite) {
      throw new Error("INSUFFICIENT_RANK");
    }

    const target = await this.findMembership(input.targetPlayerId);
    if (target) throw new Error("TARGET_ALREADY_IN_ALLIANCE");

    const openInvites = await this.countPendingRequests(
      eq(allianceRequests.allianceId, actor.allianceId),
      "invite",
    );
    if (openInvites >= MAX_PENDING_INVITES_PER_ALLIANCE) {
      throw new Error("TOO_MANY_INVITES");
    }

    const request = await this.createRequest({
      allianceId: actor.allianceId,
      playerId: input.targetPlayerId,
      kind: "invite",
      createdByPlayerId: input.actorPlayerId,
    });

    await this.mailInvite(request.id, actor, input.targetPlayerId);
  }

  private async mailInvite(
    requestId: string,
    actor: MembershipRow,
    targetPlayerId: string,
  ): Promise<void> {
    const alliance = await this.db.query.alliances.findFirst({
      where: eq(alliances.id, actor.allianceId),
      columns: { id: true, name: true, tag: true },
    });
    if (!alliance) return;

    const [kingdom] = await this.db
      .select({ id: kingdoms.id })
      .from(kingdoms)
      .where(eq(kingdoms.playerId, targetPlayerId))
      .limit(1);
    if (!kingdom) return;

    await new MailService(this.db).sendMail({
      recipientKingdomId: kingdom.id,
      category: "alliance",
      senderId: actor.playerId,
      title: "Alliance Invitation",
      body: `${actor.username} invited you to join [${alliance.tag}] ${alliance.name}.`,
      payload: {
        kind: "alliance_invite",
        requestId,
        allianceId: alliance.id,
        allianceName: alliance.name,
        allianceTag: alliance.tag,
      },
    });
  }

  async invitePlayerByUsername(input: InviteByUsernameInput): Promise<void> {
    const actor = await this.findMembership(input.actorPlayerId);
    if (!actor) throw new Error("NOT_IN_ALLIANCE");
    if (!getRankDefinition(actor.rank).canInvite) {
      throw new Error("INSUFFICIENT_RANK");
    }

    const username = input.username.trim();
    if (username.length === 0) throw new Error("PLAYER_NOT_FOUND");

    const target = await this.db.query.players.findFirst({
      where: sql`lower(${players.username}) = lower(${username})`,
      columns: { id: true },
    });
    if (!target) throw new Error("PLAYER_NOT_FOUND");

    await this.invitePlayer({
      actorPlayerId: input.actorPlayerId,
      targetPlayerId: target.id,
    });
  }

  async applyToAlliance(input: ApplyToAllianceInput): Promise<void> {
    const membership = await this.findMembership(input.playerId);
    if (membership) throw new Error("ALREADY_IN_ALLIANCE");

    const alliance = await this.db.query.alliances.findFirst({
      where: eq(alliances.id, input.allianceId),
      columns: { id: true, joinType: true },
    });
    if (!alliance) throw new Error("ALLIANCE_NOT_FOUND");
    if (alliance.joinType === "open") throw new Error("ALLIANCE_IS_OPEN");
    if (alliance.joinType === "invite_only") throw new Error("INVITE_REQUIRED");

    const openApplications = await this.countPendingRequests(
      eq(allianceRequests.playerId, input.playerId),
      "application",
    );
    if (openApplications >= MAX_PENDING_APPLICATIONS_PER_PLAYER) {
      throw new Error("TOO_MANY_APPLICATIONS");
    }

    await this.createRequest({
      allianceId: alliance.id,
      playerId: input.playerId,
      kind: "application",
      message: input.message.trim(),
      createdByPlayerId: input.playerId,
    });
  }

  async respondToRequest(
    input: RespondToRequestInput,
  ): Promise<RespondToRequestResult> {
    const [request] = await this.db
      .select()
      .from(allianceRequests)
      .where(
        and(
          eq(allianceRequests.id, input.requestId),
          eq(allianceRequests.status, "pending"),
        ),
      )
      .limit(1);
    if (!request) throw new Error("REQUEST_NOT_FOUND");

    if (request.kind === "invite") {
      if (request.playerId !== input.actorPlayerId) {
        throw new Error("NOT_REQUEST_OWNER");
      }
    } else {
      const actor = await this.findMembership(input.actorPlayerId);
      if (!actor || actor.allianceId !== request.allianceId) {
        throw new Error("NOT_IN_ALLIANCE");
      }
      if (!getRankDefinition(actor.rank).canInvite) {
        throw new Error("INSUFFICIENT_RANK");
      }
    }

    const result: RespondToRequestResult = {
      kind: request.kind,
      allianceId: request.allianceId,
      playerId: request.playerId,
      accepted: input.accept,
    };

    await this.db.transaction(async (tx) => {
      if (request.kind === "application") {
        await this.assertCanInviteLocked(
          tx,
          input.actorPlayerId,
          request.allianceId,
        );
      }
      const resolved = await this.resolveRequest(
        tx,
        request.id,
        input.accept ? "accepted" : "declined",
        input.actorPlayerId,
      );
      if (!resolved) throw new Error("REQUEST_NOT_FOUND");
      if (!input.accept) return;
      await this.addMember(
        { allianceId: request.allianceId, playerId: request.playerId },
        tx,
      );
      await this.declinePendingRequestsOf(tx, request.playerId);
    });

    if (!input.accept) return result;

    await this.syncBattles(request.playerId, request.allianceId);
    await this.pushMemberUpdate(request.allianceId, request.playerId, "joined");

    return result;
  }

  async listRequests(
    allianceId: string,
    kind: AllianceRequestKind,
  ): Promise<AllianceRequestSummary[]> {
    return await this.db
      .select({
        id: allianceRequests.id,
        allianceId: allianceRequests.allianceId,
        playerId: allianceRequests.playerId,
        username: players.username,
        kind: allianceRequests.kind,
        message: allianceRequests.message,
        createdAt: allianceRequests.createdAt,
      })
      .from(allianceRequests)
      .innerJoin(players, eq(players.id, allianceRequests.playerId))
      .where(
        and(
          eq(allianceRequests.allianceId, allianceId),
          eq(allianceRequests.kind, kind),
          eq(allianceRequests.status, "pending"),
        ),
      )
      .orderBy(desc(allianceRequests.createdAt));
  }

  async listInvitesForPlayer(
    playerId: string,
  ): Promise<AllianceInviteSummary[]> {
    const rows = await this.db
      .select({
        requestId: allianceRequests.id,
        createdAt: allianceRequests.createdAt,
        alliance: alliances,
      })
      .from(allianceRequests)
      .innerJoin(alliances, eq(alliances.id, allianceRequests.allianceId))
      .where(
        and(
          eq(allianceRequests.playerId, playerId),
          eq(allianceRequests.kind, "invite"),
          eq(allianceRequests.status, "pending"),
        ),
      )
      .orderBy(desc(allianceRequests.createdAt));

    return await Promise.all(
      rows.map(async (row) => ({
        requestId: row.requestId,
        createdAt: row.createdAt,
        alliance: {
          ...row.alliance,
          memberCount: await this.countMembers(row.alliance.id),
        },
      })),
    );
  }

  private async createRequest(
    values: typeof allianceRequests.$inferInsert,
  ): Promise<{ id: string }> {
    try {
      const [row] = await this.db
        .insert(allianceRequests)
        .values(values)
        .returning({ id: allianceRequests.id });
      if (!row) throw new Error("REQUEST_INSERT_FAILED");
      return row;
    } catch (err: any) {
      throw asAllianceError(err);
    }
  }

  private async assertCanInviteLocked(
    tx: Tx,
    playerId: string,
    allianceId: string,
  ): Promise<void> {
    const [row] = await tx
      .select({ rank: allianceMembers.rank })
      .from(allianceMembers)
      .where(
        and(
          eq(allianceMembers.playerId, playerId),
          eq(allianceMembers.allianceId, allianceId),
        ),
      )
      .for("update");
    if (!row) throw new Error("NOT_IN_ALLIANCE");
    if (!getRankDefinition(row.rank).canInvite) {
      throw new Error("INSUFFICIENT_RANK");
    }
  }

  private async countPendingRequests(
    scope: ReturnType<typeof eq>,
    kind: AllianceRequestKind,
  ): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(allianceRequests)
      .where(
        and(
          scope,
          eq(allianceRequests.kind, kind),
          eq(allianceRequests.status, "pending"),
        ),
      );
    return row?.count ?? 0;
  }

  private async findPendingRequest(
    allianceId: string,
    playerId: string,
    kind: AllianceRequestKind,
  ): Promise<{ id: string } | null> {
    const [row] = await this.db
      .select({ id: allianceRequests.id })
      .from(allianceRequests)
      .where(
        and(
          eq(allianceRequests.allianceId, allianceId),
          eq(allianceRequests.playerId, playerId),
          eq(allianceRequests.kind, kind),
          eq(allianceRequests.status, "pending"),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  private async resolveRequest(
    executor: AllianceWriter,
    requestId: string,
    status: "accepted" | "declined",
    resolvedByPlayerId: string,
  ): Promise<boolean> {
    const rows = await executor
      .update(allianceRequests)
      .set({ status, resolvedAt: new Date(), resolvedByPlayerId })
      .where(
        and(
          eq(allianceRequests.id, requestId),
          eq(allianceRequests.status, "pending"),
        ),
      )
      .returning({ id: allianceRequests.id });
    return rows.length > 0;
  }

  private async declinePendingRequestsOf(
    executor: AllianceWriter,
    playerId: string,
  ): Promise<void> {
    await executor
      .update(allianceRequests)
      .set({
        status: "declined",
        resolvedAt: new Date(),
        resolvedByPlayerId: playerId,
      })
      .where(
        and(
          eq(allianceRequests.playerId, playerId),
          eq(allianceRequests.status, "pending"),
        ),
      );
  }

  async getAllianceForPlayer(playerId: string): Promise<AllianceSummary | null> {
    const [row] = await this.db
      .select({
        id: alliances.id,
        name: alliances.name,
        tag: alliances.tag,
        description: alliances.description,
        language: alliances.language,
        joinType: alliances.joinType,
        leaderPlayerId: alliances.leaderPlayerId,
        createdAt: alliances.createdAt,
      })
      .from(allianceMembers)
      .innerJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);

    if (!row) return null;

    return { ...row, memberCount: await this.countMembers(row.id) };
  }

  async leaveAlliance(input: LeaveAllianceInput): Promise<RemovedMemberResult> {
    const member = await this.findMembership(input.playerId);
    if (!member) throw new Error("NOT_IN_ALLIANCE");
    if (member.rank === "leader") throw new Error("LEADER_MUST_TRANSFER");

    return await this.removeFromAlliance(member, "left");
  }

  async kickMember(input: KickMemberInput): Promise<RemovedMemberResult> {
    if (input.actorPlayerId === input.targetPlayerId) {
      throw new Error("CANNOT_KICK_SELF");
    }

    const actor = await this.findMembership(input.actorPlayerId);
    if (!actor) throw new Error("NOT_IN_ALLIANCE");

    const target = await this.findMembership(input.targetPlayerId);
    if (!target || target.allianceId !== actor.allianceId) {
      throw new Error("TARGET_NOT_IN_ALLIANCE");
    }

    const actorRank = getRankDefinition(actor.rank);
    if (!actorRank.canKick) throw new Error("INSUFFICIENT_RANK");
    if (getRankDefinition(target.rank).level >= actorRank.level) {
      throw new Error("INSUFFICIENT_RANK");
    }

    return await this.removeFromAlliance(target, "kicked");
  }

  private async syncBattles(
    playerId: string,
    allianceId: string | null,
  ): Promise<void> {
    const kingdomId = await kingdomIdOfPlayer(this.db, playerId);
    if (kingdomId) syncKingdomAlliance(kingdomId, allianceId);
  }

  private async removeFromAlliance(
    member: MembershipRow,
    reason: MemberRemovalReason,
  ): Promise<RemovedMemberResult> {
    const removed = await this.db
      .delete(allianceMembers)
      .where(
        and(
          eq(allianceMembers.playerId, member.playerId),
          eq(allianceMembers.allianceId, member.allianceId),
          eq(allianceMembers.rank, member.rank),
        ),
      )
      .returning({ playerId: allianceMembers.playerId });
    if (removed.length === 0) throw new Error("MEMBER_CHANGED");
    await this.syncBattles(member.playerId, null);
    await new AllianceBuildingService(this.db).evictPlayer(member.playerId);

    roomRegistry.sendAllianceMemberRemoved(
      member.allianceId,
      member.playerId,
      reason,
    );

    return {
      allianceId: member.allianceId,
      playerId: member.playerId,
      reason,
    };
  }

  async listMembers(allianceId: string): Promise<AllianceMemberSummary[]> {
    const rows = await this.db
      .select({
        playerId: allianceMembers.playerId,
        username: players.username,
        power: kingdoms.totalPower,
        rank: allianceMembers.rank,
        joinedAt: allianceMembers.joinedAt,
      })
      .from(allianceMembers)
      .innerJoin(players, eq(players.id, allianceMembers.playerId))
      .leftJoin(kingdoms, eq(kingdoms.playerId, allianceMembers.playerId))
      .where(eq(allianceMembers.allianceId, allianceId))
      .orderBy(desc(allianceMembers.rank), players.username);

    return rows.map((row) => this.toMemberSummary(row));
  }

  async setMemberRank(
    input: SetMemberRankInput,
  ): Promise<AllianceMemberSummary> {
    if (input.actorPlayerId === input.targetPlayerId) {
      throw new Error("CANNOT_CHANGE_OWN_RANK");
    }

    const actor = await this.findMembership(input.actorPlayerId);
    if (!actor) throw new Error("NOT_IN_ALLIANCE");

    const target = await this.findMembership(input.targetPlayerId);
    if (!target || target.allianceId !== actor.allianceId) {
      throw new Error("TARGET_NOT_IN_ALLIANCE");
    }

    const actorRank = getRankDefinition(actor.rank);
    const targetRank = getRankDefinition(target.rank);
    const newRank = getRankDefinition(input.rank);

    if (input.rank === "leader") {
      return await this.transferLeadership(actor, target);
    }

    if (!actorRank.canPromote) throw new Error("INSUFFICIENT_RANK");
    if (targetRank.level >= actorRank.level) {
      throw new Error("INSUFFICIENT_RANK");
    }
    if (newRank.level >= actorRank.level) throw new Error("INSUFFICIENT_RANK");

    const displacedPlayerId = newRank.isOffice
      ? await this.findOfficeHolder(actor.allianceId, input.rank)
      : null;

    try {
      await this.db.transaction(async (tx) => {
        if (newRank.isOffice) {
          await tx
            .update(allianceMembers)
            .set({ rank: TOP_NON_OFFICE_RANK })
            .where(
              and(
                eq(allianceMembers.allianceId, actor.allianceId),
                eq(allianceMembers.rank, input.rank),
              ),
            );
        }

        const [updated] = await tx
          .update(allianceMembers)
          .set({ rank: input.rank })
          .where(
            and(
              eq(allianceMembers.playerId, input.targetPlayerId),
              eq(allianceMembers.allianceId, actor.allianceId),
              eq(allianceMembers.rank, target.rank),
            ),
          )
          .returning({ playerId: allianceMembers.playerId });
        if (!updated) throw new Error("MEMBER_CHANGED");
      });
    } catch (err: any) {
      throw asAllianceError(err);
    }

    await this.pushMemberUpdate(
      actor.allianceId,
      input.targetPlayerId,
      "rank_changed",
    );
    if (displacedPlayerId && displacedPlayerId !== input.targetPlayerId) {
      await this.pushMemberUpdate(
        actor.allianceId,
        displacedPlayerId,
        "rank_changed",
      );
    }

    return this.toMemberSummary({ ...target, rank: input.rank });
  }

  private async transferLeadership(
    actor: MembershipRow,
    target: MembershipRow,
  ): Promise<AllianceMemberSummary> {
    if (actor.rank !== "leader") throw new Error("NOT_LEADER");

    try {
      await this.db.transaction(async (tx) => {
        const [demoted] = await tx
          .update(allianceMembers)
          .set({ rank: TOP_NON_OFFICE_RANK })
          .where(
            and(
              eq(allianceMembers.playerId, actor.playerId),
              eq(allianceMembers.allianceId, actor.allianceId),
              eq(allianceMembers.rank, "leader"),
            ),
          )
          .returning({ playerId: allianceMembers.playerId });
        if (!demoted) throw new Error("NOT_LEADER");

        const [updated] = await tx
          .update(allianceMembers)
          .set({ rank: "leader" })
          .where(
            and(
              eq(allianceMembers.playerId, target.playerId),
              eq(allianceMembers.allianceId, actor.allianceId),
              eq(allianceMembers.rank, target.rank),
            ),
          )
          .returning({ playerId: allianceMembers.playerId });
        if (!updated) throw new Error("MEMBER_CHANGED");

        const [crowned] = await tx
          .update(alliances)
          .set({ leaderPlayerId: target.playerId })
          .where(
            and(
              eq(alliances.id, actor.allianceId),
              eq(alliances.leaderPlayerId, actor.playerId),
            ),
          )
          .returning({ id: alliances.id });
        if (!crowned) throw new Error("NOT_LEADER");
      });
    } catch (err: any) {
      throw asAllianceError(err);
    }

    await this.pushMemberUpdate(
      actor.allianceId,
      target.playerId,
      "rank_changed",
    );
    await this.pushMemberUpdate(
      actor.allianceId,
      actor.playerId,
      "rank_changed",
    );

    return this.toMemberSummary({ ...target, rank: "leader" });
  }

  private async findOfficeHolder(
    allianceId: string,
    rank: AllianceRank,
  ): Promise<string | null> {
    const [row] = await this.db
      .select({ playerId: allianceMembers.playerId })
      .from(allianceMembers)
      .where(
        and(
          eq(allianceMembers.allianceId, allianceId),
          eq(allianceMembers.rank, rank),
        ),
      )
      .limit(1);

    return row?.playerId ?? null;
  }

  private async loadMemberSummary(
    playerId: string,
  ): Promise<AllianceMemberSummary | null> {
    const [row] = await this.db
      .select({
        playerId: allianceMembers.playerId,
        username: players.username,
        power: kingdoms.totalPower,
        rank: allianceMembers.rank,
        joinedAt: allianceMembers.joinedAt,
      })
      .from(allianceMembers)
      .innerJoin(players, eq(players.id, allianceMembers.playerId))
      .leftJoin(kingdoms, eq(kingdoms.playerId, allianceMembers.playerId))
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);

    return row ? this.toMemberSummary(row) : null;
  }

  private async pushMemberUpdate(
    allianceId: string,
    playerId: string,
    event: "joined" | "rank_changed",
  ): Promise<void> {
    const member = await this.loadMemberSummary(playerId);
    if (!member) return;

    if (event === "joined") {
      roomRegistry.sendAllianceMemberJoined(allianceId, member);
      return;
    }

    roomRegistry.sendAllianceMemberRankChanged(allianceId, member);
  }

  private async findMembership(
    playerId: string,
  ): Promise<MembershipRow | null> {
    const [row] = await this.db
      .select({
        playerId: allianceMembers.playerId,
        username: players.username,
        allianceId: allianceMembers.allianceId,
        rank: allianceMembers.rank,
        joinedAt: allianceMembers.joinedAt,
      })
      .from(allianceMembers)
      .innerJoin(players, eq(players.id, allianceMembers.playerId))
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);

    return row ?? null;
  }

  private toMemberSummary(row: {
    playerId: string;
    username: string;
    power?: number | null;
    rank: AllianceRank;
    joinedAt: Date;
  }): AllianceMemberSummary {
    const definition = getRankDefinition(row.rank);
    return {
      playerId: row.playerId,
      username: row.username,
      power: row.power ?? 0,
      rank: row.rank,
      rankName: definition.name,
      level: definition.level,
      isOffice: definition.isOffice,
      joinedAt: row.joinedAt,
    };
  }

  private async countMembers(allianceId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(allianceMembers)
      .where(eq(allianceMembers.allianceId, allianceId));

    return row?.count ?? 0;
  }
}
