import { Room, type AuthContext, type Client } from "colyseus";
import { holdsWhileMoving } from "../config/formation.config.js";
import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";
import type { AllianceBuildingWire } from "../services/alliance-building.types.js";
import { eq, ne, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  allianceMembers,
  alliances,
  commanders,
  marches,
  players,
} from "../db/schema.js";
import { roomRegistry } from "../registry/room.registry.js";
import { runDevCommand } from "../services/dev-command.service.js";
import {
  buildResourceSnapshot,
  type ResourceSnapshot,
} from "../services/resource-snapshot.js";
import { accrueKingdomResources } from "../services/resource-accrual.js";
import {
  requestSkillCast,
  type BattleDamageHit,
  type BattleEndedEvent,
  type BattleReport,
  type SkillCastEvent,
} from "../services/battle.service.js";
import {
  ChatRateLimitError,
  translateChatHistory,
  type MessageChannel,
  type ChatMessage,
} from "../services/chat.service.js";
import {
  sameLanguage,
  type DeepLTargetLang,
} from "../services/translation.service.js";
import type { AllianceMemberSummary } from "../services/alliance.service.js";
import type {
  CombatantEffects,
  MarchEffect,
} from "../services/march-effects.js";

type ChatBroadcastMessage = Omit<ChatMessage, "createdAt"> & {
  createdAt: string | Date;
};

export class MarchTroopState extends Schema {
  @type("string") troopId: string = "";
  @type("string") name: string = "";
  @type("string") type: string = "";
  @type("number") count: number = 0;
  @type("number") woundedCount: number = 0;
}

export class MarchState extends Schema {
  @type("string") id: string = "";
  @type("string") attackerKingdomId: string = "";
  @type("string") targetKingdomId: string = "";
  @type("string") status: string = "marching";
  @type([MarchTroopState]) troops = new ArraySchema<MarchTroopState>();
  @type("number") startX: number = 0;
  @type("number") startY: number = 0;
  @type("number") endX: number = 0;
  @type("number") endY: number = 0;
  @type("string") pathPoints: string = "";
  @type("string") departedAt: string = "";
  @type("string") arrivesAt: string = "";
  @type("string") returnsAt: string = "";
  @type("number") standoffRadius: number = 1.0;
}

export interface MarchTroopBroadcast {
  troopId: string;
  name: string;
  type: string;
  faction: string;
  tier: number;
  count: number;
  woundedCount: number;
  attackRange: number;
}

export class WorldRoomState extends Schema {
  @type({ map: MarchState }) marches = new MapSchema<MarchState>();
}

interface MarchSnapshot {
  id: string;
  attackerKingdomId: string;
  targetKingdomId: string;
  targetNodeId: string;
  followMarchId: string;
  targetNpcId: string;
  targetAllianceBuildingId: string;
  commanderId: string;
  commanderMarchIconKey: string;
  lieutenantId: string;
  status: string;
  stance: string;
  formation: string;
  formationPhase: string;
  formationPhaseEndsAt: string;
  formationFacing: number;
  troops: MarchTroopBroadcast[];
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  pathPoints: string;
  standoffRadius: number;
  departedAt: string;
  arrivesAt: string;
  returnsAt: string;
}

interface Viewport {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const MARCH_VIEW_MARGIN = 2;
const MARCH_VIEWPORT_MAX_SPAN = 400;

const NODE_VIEW_MARGIN = 30;

const VIEWPORT_RESYNC_MS = 1_000;

function sameViewport(current: Viewport | null, next: Viewport): boolean {
  return (
    current !== null &&
    current.minX === next.minX &&
    current.minY === next.minY &&
    current.maxX === next.maxX &&
    current.maxY === next.maxY
  );
}

function sanitizeViewport(
  msg: {
    minX?: number;
    minY?: number;
    maxX?: number;
    maxY?: number;
  } | null,
): Viewport | null {
  if (!msg || typeof msg !== "object") return null;
  const { minX, minY, maxX, maxY } = msg;
  if (
    typeof minX !== "number" ||
    typeof minY !== "number" ||
    typeof maxX !== "number" ||
    typeof maxY !== "number" ||
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY) ||
    minX > maxX ||
    minY > maxY
  ) {
    return null;
  }

  const clampSpan = (min: number, max: number): [number, number] => {
    if (max - min <= MARCH_VIEWPORT_MAX_SPAN) return [min, max];
    const center = (min + max) / 2;
    return [
      center - MARCH_VIEWPORT_MAX_SPAN / 2,
      center + MARCH_VIEWPORT_MAX_SPAN / 2,
    ];
  };
  const [vMinX, vMaxX] = clampSpan(minX, maxX);
  const [vMinY, vMaxY] = clampSpan(minY, maxY);
  return { minX: vMinX, minY: vMinY, maxX: vMaxX, maxY: vMaxY };
}

function computeMarchBounds(snapshot: MarchSnapshot): Viewport {
  let minX = Math.min(snapshot.startX, snapshot.endX);
  let maxX = Math.max(snapshot.startX, snapshot.endX);
  let minY = Math.min(snapshot.startY, snapshot.endY);
  let maxY = Math.max(snapshot.startY, snapshot.endY);

  if (snapshot.pathPoints) {
    try {
      const parsed = JSON.parse(snapshot.pathPoints);
      if (Array.isArray(parsed)) {
        for (const point of parsed) {
          if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y))
            continue;
          if (point.x < minX) minX = point.x;
          if (point.x > maxX) maxX = point.x;
          if (point.y < minY) minY = point.y;
          if (point.y > maxY) maxY = point.y;
        }
      }
    } catch {
    }
  }

  const pad = snapshot.standoffRadius + MARCH_VIEW_MARGIN;
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

interface JoinOptions {
  playerId: string;
  kingdomId: string;
}

interface SessionInfo {
  playerId: string;
  kingdomId: string;
  username: string;
  language: DeepLTargetLang;
  allianceId: string | null;
  allianceTag: string | null;
  viewport: Viewport | null;
  viewportSyncedAt: number;
  ipAddress: string | null;
}

const CHAT_HISTORY_ON_JOIN = 3;

const CHAT_CLIENT_REF_MAX = 64;

const CHAT_CLIENT_ERRORS = new Set([
  "NOT_IN_ALLIANCE",
  "ALLIANCE_REQUIRED",
  "RECIPIENT_REQUIRED",
  "GROUP_NOT_IMPLEMENTED",
]);

export class WorldRoom extends Room {
  declare state: WorldRoomState;
  private sessionInfoBySessionId = new Map<string, SessionInfo>();
  private clientByPlayerId = new Map<string, Client>();
  private clientByKingdomId = new Map<string, Client>();
  private marchRegistry = new Map<string, MarchSnapshot>();
  private effectsByCombatantId = new Map<string, MarchEffect[]>();
  private marchBounds = new Map<string, Viewport>();

  async onCreate(_options: any) {
    this.setState(new WorldRoomState());
    this.maxClients = 1000;
    this.autoDispose = false;
    this.maxMessagesPerSecond = 30;

    await this.hydrateMarchesFromDb();

    this.onMessage("ping", (client, message: { t?: number } = {}) => {
      client.send("pong", { now: Date.now(), t: message?.t ?? null });
    });

    this.onMessage(
      "viewport",
      (
        client,
        message: {
          minX?: number;
          minY?: number;
          maxX?: number;
          maxY?: number;
        } = {},
      ) => {
        const session = this.sessionInfoBySessionId.get(client.sessionId);
        if (!session) return;

        const viewport = sanitizeViewport(message);
        if (!viewport) return;
        const now = Date.now();
        if (
          sameViewport(session.viewport, viewport) &&
          now - session.viewportSyncedAt < VIEWPORT_RESYNC_MS
        ) {
          return;
        }
        session.viewport = viewport;
        session.viewportSyncedAt = now;

        const visible: MarchSnapshot[] = [];
        for (const snapshot of this.marchRegistry.values()) {
          if (this.marchVisibleTo(session, snapshot)) visible.push(snapshot);
        }
        client.send("sync_marches", { marches: visible });
        const effects = visible.map((snapshot) => ({
          combatantId: snapshot.id,
          effects: this.effectsByCombatantId.get(snapshot.id) ?? [],
        }));
        for (const [combatantId, cached] of this.effectsByCombatantId)
          if (!this.marchRegistry.has(combatantId))
            effects.push({ combatantId, effects: cached });
        client.send("combatant_effects", {
          entries: effects,
          serverNow: Date.now(),
          complete: true,
        });
      },
    );

    this.onMessage(
      "send_chat",
      async (
        client,
        message: {
          content?: string;
          channel?: string;
          sentToId?: string;
          sentToAllianceId?: string;
          replyToId?: string;
          clientRef?: string;
        } = {},
      ) => {
        const session = this.sessionInfoBySessionId.get(client.sessionId);
        if (!session) return;

        if (!message || typeof message !== "object") return;
        if (typeof message.content !== "string") return;
        const clientRef =
          typeof message.clientRef === "string" &&
          message.clientRef.length <= CHAT_CLIENT_REF_MAX
            ? message.clientRef
            : undefined;
        const optional = [
          message.sentToId,
          message.sentToAllianceId,
          message.replyToId,
        ];
        if (optional.some((v) => v != null && typeof v !== "string")) return;

        const content = message.content.trim();
        if (content.length === 0 || content.length > 500) {
          client.send("chat_error", { error: "INVALID_MESSAGE", clientRef });
          return;
        }

        const channel = (message?.channel ?? "kingdom") as MessageChannel;
        const allowed: MessageChannel[] = [
          "kingdom",
          "alliance",
          "player",
          "group",
        ];
        if (!allowed.includes(channel)) {
          client.send("chat_error", { error: "INVALID_MESSAGE", clientRef });
          return;
        }

        const app = roomRegistry.app;
        if (!app) return;

        try {
          const saved = await app.chat.sendMessage({
            senderId: session.playerId,
            channel,
            content,
            sentToId: message?.sentToId,
            sentToAllianceId: message?.sentToAllianceId,
            replyToId: message?.replyToId,
            senderUsername: session.username,
            senderAllianceId: session.allianceId,
            senderAllianceTag: session.allianceTag,
          });

          client.send("chat_sent", {
            clientRef,
            id: saved.id,
            channel: saved.channel,
            createdAt:
              saved.createdAt instanceof Date
                ? saved.createdAt.toISOString()
                : saved.createdAt,
          });
          await this.broadcastChatMessage(saved);
        } catch (err) {
          if (err instanceof ChatRateLimitError) {
            client.send("chat_error", {
              error: "RATE_LIMITED",
              retryAfterMs: err.retryAfterMs,
              clientRef,
            });
            return;
          }
          const code = err instanceof Error ? err.message : "";
          if (CHAT_CLIENT_ERRORS.has(code)) {
            client.send("chat_error", { error: code, clientRef });
            return;
          }
          console.error("[WorldRoom] send_chat failed:", err);
          client.send("chat_error", { error: "CHAT_FAILED", clientRef });
        }
      },
    );

    this.onMessage(
      "cast_skill",
      (client, message: { marchId?: string; skillId?: string } = {}) => {
        const session = this.sessionInfoBySessionId.get(client.sessionId);
        if (!session) return;

        const marchId = message?.marchId;
        if (typeof marchId !== "string" || marchId.length === 0) return;
        const skillId =
          typeof message?.skillId === "string" ? message.skillId : null;

        const result = requestSkillCast(session.kingdomId, marchId, skillId);
        if (!result.ok) {
          client.send("skill_cast_rejected", {
            marchId,
            skillId,
            error: result.error,
          });
        }
      },
    );

    this.onMessage(
      "dev_command",
      async (client, message: { raw?: string } = {}) => {
        const senderId = this.sessionInfoBySessionId.get(
          client.sessionId,
        )?.playerId;
        if (!senderId) return;

        if (typeof message?.raw !== "string") return;
        const raw = message.raw.trim();
        if (!raw.startsWith("/")) return;

        const app = roomRegistry.app;
        const session = this.sessionInfoBySessionId.get(client.sessionId);
        if (!app || !session) return;

        const result = await runDevCommand(
          {
            db,
            items: app.items,
            kingdomId: session.kingdomId,
            actor: { playerId: senderId, ipAddress: session.ipAddress },
            battlefields: app.battlefields,
            viewport:
              this.sessionInfoBySessionId.get(client.sessionId)?.viewport ??
              null,
          },
          raw,
        );

        this.sendSystemChat(client, result.message);
      },
    );
  }

  private sendSystemChat(client: Client, text: string) {
    client.send("chat_message", {
      id: "",
      senderId: "",
      senderUsername: "System",
      senderAllianceTag: null,
      channel: "kingdom",
      sentToId: null,
      sentToAllianceId: null,
      content: text,
      replyToId: null,
      isSystemMessage: true,
      createdAt: new Date().toISOString(),
    });
  }

  private async hydrateMarchesFromDb() {
    const rows = await db.query.marches.findMany({
      where: ne(marches.status, "arrived"),
      with: {
        troops: { with: { troop: { with: { stats: true } } } },
      },
    });

    const marchIconKeyByCommanderId = await this.loadMarchIconKeys(
      rows.map((row) => row.commander),
    );

    for (const row of rows) {
      this.upsertMarchSnapshot({
        id: row.id,
        attackerKingdomId: row.attackerKingdomId,
        targetKingdomId: row.targetKingdomId,
        targetNodeId: row.targetNodeId,
        followMarchId: row.followMarchId,
        targetNpcId: row.targetNpcId,
        targetAllianceBuildingId: row.targetAllianceBuildingId,
        commanderId: row.commander,
        commanderMarchIconKey: row.commander
          ? (marchIconKeyByCommanderId.get(row.commander) ?? "")
          : "",
        lieutenantId: row.lieutenant,
        status: row.status,
        stance: row.stance,
        formation: row.formation,
        formationPhase: row.formationPhase,
        formationPhaseEndsAt: row.formationPhaseEndsAt,
        formationFacing: row.formationFacing,
        troops: row.troops.map((troopRow) => ({
          troopId: troopRow.troopId,
          name: troopRow.troop.name,
          type: troopRow.troop.type,
          faction: troopRow.troop.faction,
          tier: troopRow.troop.tier,
          count: troopRow.count,
          woundedCount: troopRow.woundedCount,
          attackRange: troopRow.troop.stats?.attackRange ?? 1,
        })),
        startX: row.startX,
        startY: row.startY,
        endX: row.endX,
        endY: row.endY,
        pathPoints: row.pathPoints,
        standoffRadius: row.standoffRadius,
        departedAt: row.departedAt,
        arrivesAt: row.arrivesAt,
        returnsAt: row.returnsAt,
      });
    }
    console.log(`[WorldRoom] Hydrated ${this.marchRegistry.size} live marches`);
  }

  private async loadMarchIconKeys(
    commanderIds: (string | null)[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(commanderIds.filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map();

    const rows = await db
      .select({ id: commanders.id, marchIconKey: commanders.marchIconKey })
      .from(commanders)
      .where(inArray(commanders.id, ids));

    return new Map(rows.map((row) => [row.id, row.marchIconKey]));
  }

  private upsertMarchSnapshot(marchData: {
    id: string;
    attackerKingdomId: string;
    targetKingdomId?: string | null;
    targetNodeId?: string | null;
    followMarchId?: string | null;
    targetNpcId?: string | null;
    targetAllianceBuildingId?: string | null;
    commanderId?: string | null;
    commanderMarchIconKey?: string | null;
    lieutenantId?: string | null;
    status: string;
    stance?: string | null;
    formation?: string | null;
    formationPhase?: string | null;
    formationPhaseEndsAt?: Date | null;
    formationFacing?: number | null;
    troops?: MarchTroopBroadcast[] | undefined;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints?: string | null;
    standoffRadius: number;
    departedAt: Date;
    arrivesAt: Date;
    returnsAt?: Date | null;
  }): MarchSnapshot {
    const existing = this.marchRegistry.get(marchData.id);
    const snapshot: MarchSnapshot = {
      id: marchData.id,
      attackerKingdomId: marchData.attackerKingdomId,
      targetKingdomId: marchData.targetKingdomId ?? "",
      targetNodeId:
        marchData.targetNodeId !== undefined
          ? (marchData.targetNodeId ?? "")
          : (existing?.targetNodeId ?? ""),
      followMarchId:
        marchData.followMarchId !== undefined
          ? (marchData.followMarchId ?? "")
          : (existing?.followMarchId ?? ""),
      targetNpcId:
        marchData.targetNpcId !== undefined
          ? (marchData.targetNpcId ?? "")
          : (existing?.targetNpcId ?? ""),
      targetAllianceBuildingId:
        marchData.targetAllianceBuildingId !== undefined
          ? (marchData.targetAllianceBuildingId ?? "")
          : (existing?.targetAllianceBuildingId ?? ""),
      commanderId:
        marchData.commanderId !== undefined
          ? (marchData.commanderId ?? "")
          : (existing?.commanderId ?? ""),
      commanderMarchIconKey:
        marchData.commanderMarchIconKey !== undefined
          ? (marchData.commanderMarchIconKey ?? "")
          : (existing?.commanderMarchIconKey ?? ""),
      lieutenantId:
        marchData.lieutenantId !== undefined
          ? (marchData.lieutenantId ?? "")
          : (existing?.lieutenantId ?? ""),
      status: marchData.status,
      stance: marchData.stance ?? existing?.stance ?? "normal",
      formation: marchData.formation ?? existing?.formation ?? "none",
      formationPhase:
        marchData.formationPhase ?? existing?.formationPhase ?? "none",
      formationPhaseEndsAt:
        marchData.formationPhaseEndsAt !== undefined
          ? (marchData.formationPhaseEndsAt?.toISOString() ?? "")
          : (existing?.formationPhaseEndsAt ?? ""),
      formationFacing:
        marchData.formationFacing ?? existing?.formationFacing ?? 0,
      troops: marchData.troops ?? existing?.troops ?? [],
      startX: marchData.startX,
      startY: marchData.startY,
      endX: marchData.endX,
      endY: marchData.endY,
      pathPoints: marchData.pathPoints ?? "",
      standoffRadius: marchData.standoffRadius,
      departedAt: marchData.departedAt.toISOString(),
      arrivesAt: marchData.arrivesAt.toISOString(),
      returnsAt: marchData.returnsAt?.toISOString() ?? "",
    };
    this.marchRegistry.set(snapshot.id, snapshot);
    this.marchBounds.set(snapshot.id, computeMarchBounds(snapshot));
    return snapshot;
  }

  private marchVisibleTo(info: SessionInfo, snapshot: MarchSnapshot): boolean {
    if (snapshot.attackerKingdomId === info.kingdomId) return true;
    if (snapshot.targetKingdomId && snapshot.targetKingdomId === info.kingdomId)
      return true;
    const viewport = info.viewport;
    if (!viewport) return true;
    const bounds = this.marchBounds.get(snapshot.id);
    if (!bounds) return true;
    return (
      bounds.minX <= viewport.maxX &&
      bounds.maxX >= viewport.minX &&
      bounds.minY <= viewport.maxY &&
      bounds.maxY >= viewport.minY
    );
  }

  private sendToMarchAudience(
    type: string,
    payload: unknown,
    snapshot: MarchSnapshot,
  ) {
    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      if (this.marchVisibleTo(info, snapshot)) client.send(type, payload);
    }
  }

  static async onAuth(
    token: string,
    options: JoinOptions,
    authContext: AuthContext,
  ) {
    const app = roomRegistry.app;
    if (!app) throw new Error("Fastify app not registered");
    if (!token) throw new Error("Missing token");

    const payload = app.jwt.verify(token) as {
      playerId: string;
      kingdomId: string;
    };
    if (
      payload.playerId !== options?.playerId ||
      payload.kingdomId !== options?.kingdomId
    ) {
      throw new Error("Token mismatch");
    }
    const forwarded = authContext?.ip;
    const ipAddress = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    return { ...payload, ipAddress: ipAddress ?? null };
  }

  async onJoin(client: Client, options: JoinOptions) {
    const player = await db.query.players.findFirst({
      where: eq(players.id, options.playerId),
      columns: { username: true, preferredLanguage: true },
      with: {
        allianceMember: {
          columns: { allianceId: true },
          with: { alliance: { columns: { tag: true } } },
        },
      },
    });

    const language = (player?.preferredLanguage ?? "EN-US") as DeepLTargetLang;
    this.sessionInfoBySessionId.set(client.sessionId, {
      playerId: options.playerId,
      kingdomId: options.kingdomId,
      username: player?.username ?? "",
      language,
      allianceId: player?.allianceMember?.allianceId ?? null,
      allianceTag: player?.allianceMember?.alliance?.tag ?? null,
      viewport: null,
      viewportSyncedAt: 0,
      ipAddress:
        (client.auth as { ipAddress?: string | null } | undefined)?.ipAddress ??
        null,
    });
    const previous = this.clientByPlayerId.get(options.playerId);
    if (previous && previous.sessionId !== client.sessionId) {
      this.cleanupSession(previous.sessionId);
      try {
        previous.leave(1000);
      } catch {}
    }
    this.clientByPlayerId.set(options.playerId, client);
    this.clientByKingdomId.set(options.kingdomId, client);

    client.send("session_info", {
      playerId: options.playerId,
      username: player?.username ?? "",
      allianceId: player?.allianceMember?.allianceId ?? null,
      allianceTag: player?.allianceMember?.alliance?.tag ?? null,
    });

    client.send("sync_marches", {
      marches: Array.from(this.marchRegistry.values()),
    });

    client.send("server_time", { now: Date.now() });

    const app = roomRegistry.app;
    if (app) {
      try {
        const recent = await app.chat.getRecentMessages({
          channel: "kingdom",
          limit: CHAT_HISTORY_ON_JOIN,
        });
        if (recent.length > 0) {
          const translated = await translateChatHistory(
            recent,
            language,
            app.translation,
          );
          client.send("chat_history", {
            messages: translated.map((message) => ({
              ...message,
              createdAt:
                message.createdAt instanceof Date
                  ? message.createdAt.toISOString()
                  : message.createdAt,
            })),
          });
        }
      } catch (err) {
        console.warn("[WorldRoom] Failed to send chat history on join:", err);
      }
    }

    const kingdom = await accrueKingdomResources(db, options.kingdomId);
    if (kingdom) {
      client.send("kingdom_resources", buildResourceSnapshot(kingdom));
    }
  }

  getOnlineKingdomIds(): string[] {
    return Array.from(this.clientByKingdomId.keys());
  }

  async onLeave(client: Client, code?: number) {
    const consented = code === 1000;

    if (consented) {
      this.cleanupSession(client.sessionId);
      return;
    }

    console.log(
      `[WorldRoom] ${client.sessionId} disconnected — awaiting reconnection`,
    );

    try {
      await this.allowReconnection(client, 60);
      console.log(`[WorldRoom] ${client.sessionId} reconnected`);
    } catch {
      this.cleanupSession(client.sessionId);
      console.log(
        `[WorldRoom] ${client.sessionId} did not reconnect — cleaned up`,
      );
    }
  }

  private cleanupSession(sessionId: string) {
    const info = this.sessionInfoBySessionId.get(sessionId);
    if (!info) return;

    this.sessionInfoBySessionId.delete(sessionId);
    if (this.clientByPlayerId.get(info.playerId)?.sessionId === sessionId) {
      this.clientByPlayerId.delete(info.playerId);
    }
    if (this.clientByKingdomId.get(info.kingdomId)?.sessionId === sessionId) {
      this.clientByKingdomId.delete(info.kingdomId);
    }
  }

  onUncaughtException(error: unknown, methodName: string) {
    console.error(`[WorldRoom] uncaught exception in ${methodName}:`, error);
  }

  onDispose() {
    console.log("[WorldRoom] Disposed");
  }

  broadcastMarchStarted(marchData: {
    id: string;
    attackerKingdomId: string;
    targetKingdomId?: string | null;
    targetNodeId?: string | null;
    followMarchId?: string | null;
    targetNpcId?: string | null;
    targetAllianceBuildingId?: string | null;
    commanderId?: string | null;
    commanderMarchIconKey?: string | null;
    lieutenantId?: string | null;
    status: string;
    troops: MarchTroopBroadcast[];
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints?: string | null;
    standoffRadius: number;
    departedAt: Date;
    arrivesAt: Date;
    returnsAt?: Date | null;
  }) {
    const snapshot = this.upsertMarchSnapshot(marchData);
    this.sendToMarchAudience("march_started", { march: snapshot }, snapshot);
  }

  broadcastMarchMoved(marchData: {
    id: string;
    attackerKingdomId: string;
    targetKingdomId?: string | null;
    targetNodeId?: string | null;
    followMarchId?: string | null;
    targetNpcId?: string | null;
    targetAllianceBuildingId?: string | null;
    status: string;
    stance?: string | null;
    formation?: string | null;
    formationPhase?: string | null;
    formationPhaseEndsAt?: Date | null;
    formationFacing?: number | null;
    troops?: MarchTroopBroadcast[] | undefined;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints?: string | null;
    standoffRadius: number;
    departedAt: Date;
    arrivesAt: Date;
    returnsAt?: Date | null;
  }) {
    const snapshot = this.upsertMarchSnapshot(marchData);
    this.sendToMarchAudience("march_moved", { march: snapshot }, snapshot);
  }

  broadcastMarchRetimed(retime: {
    id: string;
    startX: number;
    startY: number;
    pathPoints: string | null;
    departedAt: Date;
    arrivesAt: Date;
    returnsAt: Date | null;
  }) {
    const snapshot = this.marchRegistry.get(retime.id);
    if (!snapshot) return;

    snapshot.startX = retime.startX;
    snapshot.startY = retime.startY;
    snapshot.pathPoints = retime.pathPoints ?? "";
    snapshot.departedAt = retime.departedAt.toISOString();
    snapshot.arrivesAt = retime.arrivesAt.toISOString();
    if (retime.returnsAt) snapshot.returnsAt = retime.returnsAt.toISOString();
    this.marchBounds.set(snapshot.id, computeMarchBounds(snapshot));

    this.sendToMarchAudience(
      "march_retimed",
      {
        marchId: snapshot.id,
        startX: snapshot.startX,
        startY: snapshot.startY,
        pathPoints: snapshot.pathPoints,
        departedAt: snapshot.departedAt,
        arrivesAt: snapshot.arrivesAt,
        returnsAt: snapshot.returnsAt,
      },
      snapshot,
    );
  }

  broadcastMarchReaimed(reaim: {
    id: string;
    status: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    departedAt: Date;
    arrivesAt: Date;
  }) {
    const snapshot = this.marchRegistry.get(reaim.id);
    if (!snapshot) return;

    snapshot.status = reaim.status;
    snapshot.stance = "normal";
    if (!holdsWhileMoving(snapshot.formation)) {
      snapshot.formation = "none";
      snapshot.formationPhase = "none";
      snapshot.formationPhaseEndsAt = "";
    }
    snapshot.startX = reaim.startX;
    snapshot.startY = reaim.startY;
    snapshot.endX = reaim.endX;
    snapshot.endY = reaim.endY;
    snapshot.pathPoints = "";
    snapshot.departedAt = reaim.departedAt.toISOString();
    snapshot.arrivesAt = reaim.arrivesAt.toISOString();
    this.marchBounds.set(snapshot.id, computeMarchBounds(snapshot));

    this.sendToMarchAudience(
      "march_reaimed",
      {
        marchId: snapshot.id,
        status: snapshot.status,
        startX: snapshot.startX,
        startY: snapshot.startY,
        endX: snapshot.endX,
        endY: snapshot.endY,
        departedAt: snapshot.departedAt,
        arrivesAt: snapshot.arrivesAt,
      },
      snapshot,
    );
  }

  broadcastMarchFormationChanged(
    marchId: string,
    state: {
      formation: string;
      formationPhase: string;
      formationPhaseEndsAt: string;
      formationFacing: number;
    },
  ) {
    const payload = { marchId, ...state };
    const snapshot = this.marchRegistry.get(marchId);
    if (snapshot) {
      snapshot.formation = state.formation;
      snapshot.formationPhase = state.formationPhase;
      snapshot.formationPhaseEndsAt = state.formationPhaseEndsAt;
      snapshot.formationFacing = state.formationFacing;
      this.sendToMarchAudience("march_formation_changed", payload, snapshot);
      return;
    }
    this.broadcast("march_formation_changed", payload);
  }

  broadcastMarchEmote(marchId: string, emote: string) {
    const snapshot = this.marchRegistry.get(marchId);
    if (!snapshot) return;
    this.sendToMarchAudience("march_emote", { marchId, emote }, snapshot);
  }

  broadcastMarchTroopsChanged(marchId: string, troops: MarchTroopBroadcast[]) {
    const snapshot = this.marchRegistry.get(marchId);
    if (snapshot) {
      snapshot.troops = troops;
      this.sendToMarchAudience(
        "march_troops_changed",
        { marchId, troops },
        snapshot,
      );
      return;
    }
    this.broadcast("march_troops_changed", { marchId, troops });
  }

  broadcastMarchUpdated(marchId: string, status: string, returnsAt?: Date) {
    const snapshot = this.marchRegistry.get(marchId);
    if (!snapshot) return;

    snapshot.status = status;
    if (returnsAt) snapshot.returnsAt = returnsAt.toISOString();

    this.sendToMarchAudience(
      "march_updated",
      { marchId, status, returnsAt: returnsAt?.toISOString() },
      snapshot,
    );
  }

  broadcastMarchRemoved(marchId: string) {
    this.marchRegistry.delete(marchId);
    this.marchBounds.delete(marchId);
    this.effectsByCombatantId.delete(marchId);
    this.broadcast("march_removed", { marchId });
  }

  private sendToBattleAudience(
    type: string,
    payload: unknown,
    battleMarchIds: string[],
  ) {
    const battleMarches = battleMarchIds
      .map((marchId) => this.marchRegistry.get(marchId))
      .filter((snapshot): snapshot is MarchSnapshot => Boolean(snapshot));

    if (battleMarches.length === 0) {
      this.broadcast(type, payload);
      return;
    }

    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      if (battleMarches.some((march) => this.marchVisibleTo(info, march))) {
        client.send(type, payload);
      }
    }
  }

  broadcastBattleArmiesHealed(
    battleId: string,
    entries: Array<{ combatantId: string; heals: number[] }>,
    battleMarchIds: string[],
    turnMs: number,
  ) {
    this.sendToBattleAudience(
      "battle_armies_healed",
      { battleId, entries, turnMs },
      battleMarchIds,
    );
  }

  broadcastBattleArmiesDamaged(
    battleId: string,
    entries: Array<{
      combatantId: string;
      damage: number;
      hits: BattleDamageHit[];
    }>,
    battleMarchIds: string[],
    turnMs: number,
  ) {
    this.sendToBattleAudience(
      "battle_armies_damaged",
      { battleId, entries, turnMs },
      battleMarchIds,
    );
  }

  broadcastBattleRageChanged(
    battleId: string,
    maxRage: number,
    entries: Array<{ combatantId: string; rage: number }>,
    battleMarchIds: string[],
  ) {
    this.sendToBattleAudience(
      "battle_rage_changed",
      { battleId, maxRage, entries },
      battleMarchIds,
    );
  }

  broadcastBattleSkillsCast(
    battleId: string,
    entries: SkillCastEvent[],
    battleMarchIds: string[],
  ) {
    this.sendToBattleAudience(
      "battle_skills_cast",
      { battleId, entries },
      battleMarchIds,
    );
  }

  broadcastBattleDebuffsApplied(
    battleId: string,
    entries: { combatantId: string; debuff: string }[],
    battleMarchIds: string[],
  ) {
    this.sendToBattleAudience(
      "battle_debuffs_applied",
      { battleId, entries },
      battleMarchIds,
    );
  }

  broadcastCombatantEffects(entries: CombatantEffects[], marchIds: string[]) {
    for (const entry of entries) {
      if (entry.effects.length === 0)
        this.effectsByCombatantId.delete(entry.combatantId);
      else this.effectsByCombatantId.set(entry.combatantId, entry.effects);
    }
    this.sendToBattleAudience(
      "combatant_effects",
      { entries, serverNow: Date.now(), complete: false },
      marchIds,
    );
  }

  broadcastBattleSkillsTriggered(
    battleId: string,
    entries: { combatantId: string; skillId: string; skillName: string }[],
    battleMarchIds: string[],
  ) {
    this.sendToBattleAudience(
      "battle_skills_triggered",
      { battleId, entries },
      battleMarchIds,
    );
  }

  broadcastBattleEnded(event: BattleEndedEvent) {
    const battleMarchIds = event.armies
      .map((army) => army.marchId)
      .filter((marchId): marchId is string => Boolean(marchId));

    this.sendToBattleAudience("battle_ended", event, battleMarchIds);
  }

  sendSiegeAlert(
    defenderPlayerId: string,
    data: {
      marchId: string;
      attackerKingdomId: string;
      siegeExpiresAt: string;
    },
  ) {
    this.clientByPlayerId.get(defenderPlayerId)?.send("siege_alert", data);
  }

  sendBattleResult(playerIds: string[], report: BattleReport) {
    for (const playerId of playerIds) {
      this.clientByPlayerId.get(playerId)?.send("battle_result", report);
    }
  }

  sendPlayerNotification(playerId: string, type: string, data: any) {
    this.clientByPlayerId.get(playerId)?.send(type, data);
  }

  async setSessionAlliance(playerId: string, _hint: string | null) {
    const [membership] = await db
      .select({ allianceId: allianceMembers.allianceId, tag: alliances.tag })
      .from(allianceMembers)
      .innerJoin(alliances, eq(alliances.id, allianceMembers.allianceId))
      .where(eq(allianceMembers.playerId, playerId))
      .limit(1);
    const allianceId = membership?.allianceId ?? null;
    const allianceTag = membership?.tag ?? null;

    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info || info.playerId !== playerId) continue;
      info.allianceId = allianceId;
      info.allianceTag = allianceTag;
      client.send("alliance_changed", { allianceId, allianceTag });
    }

    this.broadcast("kingdom_alliance_changed", { playerId, allianceTag });
  }

  async clearAllianceSessions(allianceId: string) {
    const playerIds = new Set<string>();
    for (const info of this.sessionInfoBySessionId.values()) {
      if (info.allianceId === allianceId) playerIds.add(info.playerId);
    }
    for (const playerId of playerIds) {
      await this.setSessionAlliance(playerId, null);
    }
  }

  private sendToAlliance(allianceId: string, type: string, payload: unknown) {
    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (info?.allianceId !== allianceId) continue;

      client.send(type, payload);
    }
  }

  private toMemberWire(allianceId: string, member: AllianceMemberSummary) {
    return {
      ...member,
      allianceId,
      joinedAt: member.joinedAt.toISOString(),
    };
  }

  sendAllianceMemberJoined(allianceId: string, member: AllianceMemberSummary) {
    this.sendToAlliance(
      allianceId,
      "alliance_member_joined",
      this.toMemberWire(allianceId, member),
    );
  }

  sendAllianceMemberRankChanged(
    allianceId: string,
    member: AllianceMemberSummary,
  ) {
    this.sendToAlliance(
      allianceId,
      "alliance_member_rank_changed",
      this.toMemberWire(allianceId, member),
    );
  }

  sendAllianceMemberRemoved(
    allianceId: string,
    playerId: string,
    reason: string,
  ) {
    this.sendToAlliance(allianceId, "alliance_member_removed", {
      allianceId,
      playerId,
      reason,
    });
  }

  sendNewMail(kingdomId: string, mail: unknown) {
    this.clientByKingdomId.get(kingdomId)?.send("new_mail", mail);
  }

  sendKingdomTroopsChanged(
    playerId: string,
    kingdomId: string,
    troops: unknown[],
  ) {
    this.clientByPlayerId
      .get(playerId)
      ?.send("kingdom_troops_changed", { kingdomId, troops });
  }

  sendKingdomResources(playerId: string, snapshot: ResourceSnapshot) {
    this.clientByPlayerId.get(playerId)?.send("kingdom_resources", snapshot);
  }

  sendCommanderUnlocked(playerId: string, commander: unknown) {
    this.clientByPlayerId.get(playerId)?.send("commander_unlocked", commander);
  }

  sendInventoryChanged(playerId: string) {
    this.clientByPlayerId.get(playerId)?.send("inventory_changed", {});
  }

  sendWildGathered(playerId: string, gathered: unknown) {
    this.clientByPlayerId.get(playerId)?.send("wild_gathered", gathered);
  }

  sendCraftingCompleted(playerId: string, completed: unknown) {
    this.clientByPlayerId.get(playerId)?.send("crafting_completed", completed);
  }

  sendCommanderProgress(playerId: string, progress: unknown) {
    this.clientByPlayerId.get(playerId)?.send("commander_progress", progress);
  }

  async broadcastChatMessage(message: ChatBroadcastMessage) {
    const wire = {
      ...message,
      createdAt:
        message.createdAt instanceof Date
          ? message.createdAt.toISOString()
          : message.createdAt,
    };

    const senderClient = this.clientByPlayerId.get(message.senderId);
    const recipients = this.resolveChatRecipients(message, senderClient);
    if (recipients.length === 0) return;

    const translation = roomRegistry.app?.translation ?? null;
    if (!translation) {
      for (const client of recipients) client.send("chat_message", wire);
      return;
    }

    const langs = new Set<DeepLTargetLang>();
    for (const client of recipients) {
      const lang = this.sessionInfoBySessionId.get(client.sessionId)?.language;
      if (lang) langs.add(lang);
    }

    const { byLanguage, detectedSourceLang } =
      await translation.translateToMany(message.content, [...langs]);

    if (detectedSourceLang && message.id) {
      roomRegistry.app?.chat
        .recordDetectedSourceLang(message.id, detectedSourceLang)
        .catch(() => {});
    }

    const payloadByLang = new Map<DeepLTargetLang, typeof wire>();
    for (const client of recipients) {
      const lang = this.sessionInfoBySessionId.get(client.sessionId)?.language;
      const translated = lang ? byLanguage.get(lang) : undefined;

      let payload = wire;
      if (lang && translated !== undefined) {
        let cached = payloadByLang.get(lang);
        if (!cached) {
          cached = { ...wire, content: translated };
          payloadByLang.set(lang, cached);
        }
        payload = cached;
      }
      client.send("chat_message", payload);
    }
  }

  private resolveChatRecipients(
    message: ChatBroadcastMessage,
    senderClient: Client | undefined,
  ): Client[] {
    if (message.channel === "player") {
      const recipient = message.sentToId
        ? this.clientByPlayerId.get(message.sentToId)
        : undefined;
      return recipient && recipient.sessionId !== senderClient?.sessionId
        ? [recipient]
        : [];
    }

    const out: Client[] = [];
    for (const client of this.clients) {
      if (client.sessionId === senderClient?.sessionId) continue;
      if (message.channel === "alliance") {
        const info = this.sessionInfoBySessionId.get(client.sessionId);
        if (!info?.allianceId || info.allianceId !== message.sentToAllianceId)
          continue;
      }
      out.push(client);
    }
    return out;
  }

  broadcastNpcSpawned(npc: {
    id: string;
    type: string;
    tier: number;
    classification: string;
    portraitKey: string;
    prefabKey: string;
    level: number;
    name: string;
    description: string | null;
    status: string;
    mapX: number;
    mapY: number;
    standoffRadius: number;
    troops: {
      troopId: string;
      type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
      name: string;
      count: number;
      power: number;
    }[];
  }) {
    this.broadcast("npc_spawned", { npc });
  }

  broadcastNpcStatusChanged(
    npcId: string,
    status: string,
    engagedKingdomIds: string[] = [],
  ) {
    this.broadcast("npc_status_changed", { npcId, status, engagedKingdomIds });
  }

  broadcastNpcRemoved(npcId: string) {
    this.broadcast("npc_removed", { npcId });
  }

  broadcastNpcMoved(
    npcId: string,
    mapX: number,
    mapY: number,
    durationMs: number,
  ) {
    this.broadcast("npc_moved", { npcId, mapX, mapY, durationMs });
  }

  broadcastNpcTroopsChanged(npcId: string, troops: MarchTroopBroadcast[]) {
    this.broadcast("npc_troops_changed", { npcId, troops });
  }

  broadcastBattlefieldCells(
    cellSize: number,
    cells: Array<{
      cellX: number;
      cellY: number;
      casualties: number;
      mix: Array<{
        type: string;
        faction: string;
        tier: number;
        count: number;
      }>;
      lastAt: string;
    }>,
  ) {
    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      const visible = cells.filter((cell) =>
        this.pointVisibleTo(
          info,
          (cell.cellX + 0.5) * cellSize,
          (cell.cellY + 0.5) * cellSize,
        ),
      );
      if (visible.length > 0) {
        client.send("battlefield_cells", { cellSize, cells: visible });
      }
    }
  }

  private pointVisibleTo(info: SessionInfo, x: number, y: number): boolean {
    const viewport = info.viewport;
    if (!viewport) return true;
    return (
      x >= viewport.minX - NODE_VIEW_MARGIN &&
      x <= viewport.maxX + NODE_VIEW_MARGIN &&
      y >= viewport.minY - NODE_VIEW_MARGIN &&
      y <= viewport.maxY + NODE_VIEW_MARGIN
    );
  }

  broadcastNodesSpawned(
    spawned: Array<{
      id: string;
      category: string;
      subtype: string;
      tier: number;
      status: string;
      mapX: number;
      mapY: number;
      radius: number;
      data: Record<string, unknown>;
      name: string;
      description: string | null;
      modelKey: string;
    }>,
  ) {
    if (spawned.length === 0) return;
    const fullPayload = { nodes: spawned };

    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      if (!info.viewport) {
        client.send("nodes_spawned", fullPayload);
        continue;
      }
      const visible = spawned.filter((node) =>
        this.pointVisibleTo(info, node.mapX, node.mapY),
      );
      if (visible.length === 0) continue;
      client.send(
        "nodes_spawned",
        visible.length === spawned.length ? fullPayload : { nodes: visible },
      );
    }
  }

  broadcastNodeDataChanged(
    nodeId: string,
    data: Record<string, unknown>,
    mapX: number,
    mapY: number,
  ) {
    const payload = { nodeId, data };
    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      if (this.pointVisibleTo(info, mapX, mapY)) {
        client.send("node_data_changed", payload);
      }
    }
  }

  broadcastNodeOccupancyChanged(change: {
    nodeId: string;
    occupiedByMarchId: string | null;
    occupantKingdomId: string | null;
    occupantKingdomName: string | null;
    occupantPlayerName: string | null;
    mapX: number;
    mapY: number;
  }) {
    const payload = {
      nodeId: change.nodeId,
      occupiedByMarchId: change.occupiedByMarchId,
      occupantKingdomId: change.occupantKingdomId,
      occupantKingdomName: change.occupantKingdomName,
      occupantPlayerName: change.occupantPlayerName,
    };
    for (const client of this.clients) {
      const info = this.sessionInfoBySessionId.get(client.sessionId);
      if (!info) continue;
      if (this.pointVisibleTo(info, change.mapX, change.mapY)) {
        client.send("node_occupancy_changed", payload);
      }
    }
  }

  broadcastNodesRemoved(removed: Array<{ nodeId: string; category: string }>) {
    this.broadcast("nodes_removed", { nodes: removed });
  }

  sendKingdomPower(playerId: string, kingdomId: string, totalPower: number) {
    this.clientByPlayerId
      .get(playerId)
      ?.send("kingdom_power_changed", { kingdomId, totalPower });
  }

  broadcastAllianceBuildingPlaced(building: AllianceBuildingWire) {
    this.broadcast("alliance_building_placed", { building });
  }

  broadcastAllianceBuildingChanged(building: AllianceBuildingWire) {
    this.broadcast("alliance_building_changed", { building });
  }

  broadcastAllianceBuildingRemoved(buildingId: string) {
    this.broadcast("alliance_building_removed", { buildingId });
  }
}
