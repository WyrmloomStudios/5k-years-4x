import type { DB } from "../db/index.js";
import {
  marches,
  marchTroops,
  kingdoms,
  kingdomTroops,
  commanders,
  kingdomCommanders,
  npcs,
  nodes,
  marchStatusEnum,
} from "../db/schema.js";
import { requireTroopEntries } from "../db/troop-catalog.js";
import { holdRangeOf } from "./combat-range.js";
import {
  combatSpeedMultiplier,
  registerMomentum,
  samePace,
} from "./combat-speed.js";
import {
  FORMATIONS,
  NO_FORMATION,
  holdsWhileMoving,
  isFormationKey,
} from "../config/formation.config.js";
import {
  departurePlan,
  effectiveFormation,
  formationSupported,
  formationWire,
  unformingFields,
} from "./formation-state.js";
import {
  eq,
  and,
  or,
  ne,
  inArray,
  isNotNull,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  SIEGE_DEFEND_WINDOW_SECONDS,
  MIN_MARCH_DISTANCE,
  KINGDOM_STANDOFF_RADIUS,
  MIN_MARCH_SPEED_MULTIPLIER,
  MIN_TRAVEL_SECONDS,
  WEDGE_OVERRUN_DISTANCE,
  computeMarchStandoffRadius,
} from "../config/march.config.js";

export type MarchStatus = (typeof marchStatusEnum.enumValues)[number];

const PACED_STATUSES: readonly MarchStatus[] = [
  "marching",
  "returning",
  "broken",
  "battling",
];

export const PACED_LEG_COLUMNS = {
  id: marches.id,
  status: marches.status,
  startX: marches.startX,
  startY: marches.startY,
  endX: marches.endX,
  endY: marches.endY,
  pathPoints: marches.pathPoints,
  departedAt: marches.departedAt,
  arrivesAt: marches.arrivesAt,
  returnsAt: marches.returnsAt,
  speedUnitsPerSecond: marches.speedUnitsPerSecond,
  paceMultiplier: marches.paceMultiplier,
  pacedLegDepartedAt: marches.pacedLegDepartedAt,
  formation: marches.formation,
  formationPhase: marches.formationPhase,
  formationPhaseEndsAt: marches.formationPhaseEndsAt,
  formationFacing: marches.formationFacing,
};

export type RetimeResult = "retimed" | "not_moving" | "stale";

export type PacedLeg = {
  id: string;
  status: MarchStatus;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  pathPoints: string | null;
  departedAt: Date;
  arrivesAt: Date;
  returnsAt: Date | null;
  speedUnitsPerSecond: number;
  paceMultiplier: number;
  pacedLegDepartedAt: Date | null;
  formation: string;
  formationPhase: string;
  formationPhaseEndsAt: Date | null;
  formationFacing: number;
};

const MOVABLE_STATUSES: readonly MarchStatus[] = [
  "holding",
  "marching",
  "rallying",
  "returning",
  "battling",
  "gathering",
  "garrisoned",
];

const FOLLOWABLE_STATUSES: readonly MarchStatus[] = [
  "holding",
  "marching",
  "rallying",
  "battling",
  "gathering",
  "garrisoned",
];

const RECALLABLE_STATUSES: readonly MarchStatus[] = [
  "marching",
  "holding",
  "gathering",
  "battling",
  "sieging",
  "reinforcing",
  "rallying",
  "garrisoned",
];

const MARCH_WRITE_ATTEMPTS = 3;

const CLEARED_GATHER = {
  gatherStartedAt: null,
  gatherEndsAt: null,
  gatherRatePerHour: null,
  gatherTarget: null,
} as const;

class LostRace extends Error {}

type MarchUpdate = Partial<typeof marches.$inferInsert>;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

interface Settlement {
  cargoAmount: number;
  cargoMaterials: Record<string, number>;
  fields: MarchUpdate;
}

export interface Plunder {
  resource: ResourceKey;
  amount: number;
  materials: Record<string, number>;
}
const GATHER_EARLY_TOLERANCE_MS = 50;

type MarchRow = typeof marches.$inferSelect;

interface TroopCountsByType {
  infantry: number;
  cavalry: number;
  archers: number;
  spearmen: number;
  siege: number;
}

function bucketByType(
  resolved: {
    type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
    requested: number;
  }[],
): TroopCountsByType {
  const out: TroopCountsByType = {
    infantry: 0,
    cavalry: 0,
    archers: 0,
    spearmen: 0,
    siege: 0,
  };
  for (const row of resolved) {
    if (row.type === "archer") out.archers += row.requested;
    else out[row.type] += row.requested;
  }
  return out;
}
import {
  scheduleGatherComplete,
  scheduleMarchArrival,
  scheduleMarchReturn,
  cancelMarchSchedule,
} from "../schedulers/march.scheduler.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  EMOTE_HIDDEN_STATUSES,
  MARCH_EMOTE_COOLDOWN_MS,
  type MarchEmote,
} from "../config/emote.config.js";
import { TroopService } from "./troop.service.js";
import { areAllied } from "./alliance-relations.js";
import { harvestLocked } from "./resource-node.service.js";
import { creditKingdomResource, grantMaterials } from "./kingdom-resources.js";
import {
  materialRolls,
  mergeMaterials,
  rollMaterials,
} from "../config/material.config.js";
import { loadMarchTroops } from "../db/march-troop.helpers.js";
import {
  carryableAmount,
  isResourceKey,
  MILLISECONDS_PER_HOUR,
} from "../config/gathering.config.js";
import type { ResourceKey } from "../config/resource-node.config.js";
import {
  commanderKit,
  marchStatMultiplier,
  momentumProfile,
  resolveStatPercent,
  type MarchLeadership,
} from "./skill-effect.js";
import { isWorkingWild, WildService } from "./wild.service.js";
import { isWildNodeData } from "../config/wild.config.js";
import { kingdomBuildingLevels } from "./building-levels.js";
import { unmetRequirement } from "../config/production.config.js";
import type { MarchMomentum, MarchTarget } from "../db/schema.js";
import { allianceBuildings } from "../db/schema.js";
import { allianceIdOfKingdom } from "./alliance-relations.js";
import {
  foldAllianceBuilding,
  publishAllianceBuilding,
  type AllianceBuildingRow,
} from "./alliance-building-progress.js";

export interface SendMarchInput {
  kingdomId: string;
  endX: number;
  endY: number;
  pathPoints?: { x: number; y: number }[] | undefined;
  targetKingdomId?: string | undefined;
  targetNpcId?: string | undefined;
  targetMarchId?: string | undefined;
  targetNodeId?: string | undefined;
  targetAllianceBuildingId?: string | undefined;
  commanderId: string;
  lieutenantId?: string | undefined;
  troops: Record<string, number>;
}

export interface MoveMarchInput {
  marchId: string;
  kingdomId: string;
  playerId: string;
  endX: number;
  endY: number;
  pathPoints?: { x: number; y: number }[] | undefined;
  targetKingdomId?: string | undefined;
  targetNodeId?: string | undefined;
}

export interface FollowMarchInput {
  marchId: string;
  kingdomId: string;
  playerId: string;
  targetMarchId: string | null;
  targetNpcId: string | null;
}

export class MarchService {
  private readonly lastEmoteAtByMarchId = new Map<string, number>();

  constructor(
    private readonly db: DB,
    private readonly random: () => number = Math.random,
    private readonly now: () => number = Date.now,
  ) {}

  async sendMarchEmote({
    kingdomId,
    marchId,
    playerId,
    emote,
  }: {
    kingdomId: string;
    marchId: string;
    playerId: string;
    emote: MarchEmote;
  }) {
    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    const march = await this.db.query.marches.findFirst({
      where: and(
        eq(marches.id, marchId),
        eq(marches.attackerKingdomId, kingdomId),
      ),
    });
    if (!march) throw new Error("MARCH_NOT_FOUND");
    if (
      (EMOTE_HIDDEN_STATUSES as readonly MarchStatus[]).includes(march.status)
    ) {
      throw new Error("INVALID_STATUS");
    }

    const now = this.now();
    const lastEmoteAt = this.lastEmoteAtByMarchId.get(marchId);
    if (
      lastEmoteAt !== undefined &&
      now - lastEmoteAt < MARCH_EMOTE_COOLDOWN_MS
    ) {
      throw new Error("EMOTE_COOLDOWN");
    }
    this.pruneEmoteCooldowns(now);
    this.lastEmoteAtByMarchId.set(marchId, now);

    roomRegistry.broadcastMarchEmote(marchId, emote);
    return { marchId, emote };
  }

  private pruneEmoteCooldowns(now: number) {
    for (const [marchId, emotedAt] of this.lastEmoteAtByMarchId) {
      if (now - emotedAt >= MARCH_EMOTE_COOLDOWN_MS) {
        this.lastEmoteAtByMarchId.delete(marchId);
      }
    }
  }

  async getActiveMarches(kingdomId: string) {
    return this.db
      .select()
      .from(marches)
      .where(
        and(
          eq(marches.attackerKingdomId, kingdomId),
          ne(marches.status, "arrived"),
        ),
      );
  }

  async sendMarch(input: SendMarchInput) {
    const {
      kingdomId,
      endX,
      endY,
      pathPoints,
      targetKingdomId,
      targetNpcId,
      targetMarchId,
      targetNodeId,
      targetAllianceBuildingId,
      commanderId,
      lieutenantId,
      troops: troopRequest,
    } = input;

    const resolved = await this.resolveTroopRequest(kingdomId, troopRequest);
    const byType = bucketByType(resolved);

    const commanderMarchIconKey = await this.resolveMarchCommanders(
      kingdomId,
      commanderId,
      lieutenantId,
    );

    const kingdom = await this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdomId),
    });
    if (!kingdom) throw new Error("KINGDOM_NOT_FOUND");

    const startX = kingdom.mapX;
    const startY = kingdom.mapY;

    const marchStandoffRadius = computeMarchStandoffRadius({
      infantry: byType.infantry,
      cavalry: byType.cavalry,
      archer: byType.archers,
      siege: byType.siege,
    });
    const marchHoldRange = holdRangeOf(
      resolved.map((troop) => ({
        type: troop.type,
        count: troop.requested,
        attackRange: troop.attackRange,
      })),
    );

    let aimX = endX;
    let aimY = endY;
    let resolvedFollowMarchId: string | null = null;
    let resolvedTargetNpcId: string | null = null;
    let resolvedTargetNodeId: string | null = null;
    let resolvedTargetAllianceBuildingId: string | null = null;
    let effectivePathPoints = pathPoints;
    if (targetKingdomId) {
      const targetKingdom = await this.db.query.kingdoms.findFirst({
        where: eq(kingdoms.id, targetKingdomId),
      });
      if (!targetKingdom) throw new Error("KINGDOM_NOT_FOUND");
      if (await areAllied(this.db, kingdomId, targetKingdomId)) {
        throw new Error("INVALID_TARGET");
      }
      const standoff = MarchService.applyStandoff(
        { x: startX, y: startY },
        { x: targetKingdom.mapX, y: targetKingdom.mapY },
        marchStandoffRadius + KINGDOM_STANDOFF_RADIUS,
      );
      aimX = standoff.x;
      aimY = standoff.y;
      effectivePathPoints = undefined;
    } else if (targetNpcId) {
      const targetNpc = await this.db.query.npcs.findFirst({
        where: eq(npcs.id, targetNpcId),
      });
      if (!targetNpc) throw new Error("NPC_NOT_FOUND");
      if (targetNpc.status === "defeated") throw new Error("TARGET_GONE");
      const standoff = MarchService.applyStandoff(
        { x: startX, y: startY },
        { x: targetNpc.mapX, y: targetNpc.mapY },
        MarchService.reachableStandoff(
          { x: startX, y: startY },
          { x: targetNpc.mapX, y: targetNpc.mapY },
          marchStandoffRadius + targetNpc.standoffRadius,
          marchHoldRange,
        ),
      );
      aimX = standoff.x;
      aimY = standoff.y;
      resolvedTargetNpcId = targetNpcId;
      effectivePathPoints = undefined;
    } else if (targetMarchId) {
      const targetMarch = await this.db.query.marches.findFirst({
        where: eq(marches.id, targetMarchId),
      });
      if (!targetMarch) throw new Error("TARGET_NOT_FOUND");
      if (
        targetMarch.attackerKingdomId === kingdomId ||
        (await areAllied(this.db, kingdomId, targetMarch.attackerKingdomId))
      )
        throw new Error("INVALID_TARGET");
      if (
        targetMarch.status === "arrived" ||
        targetMarch.status === "garrisoned"
      )
        throw new Error("TARGET_GONE");
      const targetPos = MarchService.computeCurrentPosition(targetMarch);
      const standoff = MarchService.applyStandoff(
        { x: startX, y: startY },
        targetPos,
        MarchService.reachableStandoff(
          { x: startX, y: startY },
          targetPos,
          marchStandoffRadius + targetMarch.standoffRadius,
          marchHoldRange,
        ),
      );
      aimX = standoff.x;
      aimY = standoff.y;
      resolvedFollowMarchId = targetMarchId;
      effectivePathPoints = undefined;
    } else if (targetNodeId) {
      const targetNode = await this.db.query.nodes.findFirst({
        where: eq(nodes.id, targetNodeId),
      });
      if (!targetNode) throw new Error("TARGET_NOT_FOUND");
      if (targetNode.status !== "active") throw new Error("TARGET_GONE");
      if (targetNode.occupiedByMarchId) throw new Error("NODE_OCCUPIED");
      await this.assertNodeUnlocked(kingdomId, targetNode);
      aimX = targetNode.mapX;
      aimY = targetNode.mapY;
      resolvedTargetNodeId = targetNodeId;
      effectivePathPoints = undefined;
    } else if (targetAllianceBuildingId) {
      const building = await this.db.query.allianceBuildings.findFirst({
        where: eq(allianceBuildings.id, targetAllianceBuildingId),
      });
      if (!building) throw new Error("TARGET_NOT_FOUND");
      const allianceId = await allianceIdOfKingdom(this.db, kingdomId);
      if (!allianceId || allianceId !== building.allianceId) {
        throw new Error("INVALID_TARGET");
      }
      aimX = building.mapX;
      aimY = building.mapY;
      resolvedTargetAllianceBuildingId = targetAllianceBuildingId;
      effectivePathPoints = undefined;
    }

    const normalizedPath = this.normalizePath(
      { x: startX, y: startY },
      { x: aimX, y: aimY },
      effectivePathPoints,
    );
    const distance = this.calculatePathLength(normalizedPath);

    if (distance < MIN_MARCH_DISTANCE) throw new Error("TOO_CLOSE");

    const marchTarget: MarchTarget | null = resolvedTargetNodeId
      ? "resource_node"
      : targetKingdomId
        ? "kingdom"
        : resolvedTargetNpcId
          ? "npc"
          : resolvedFollowMarchId
            ? "march"
            : resolvedTargetAllianceBuildingId
              ? "alliance_building"
              : null;

    let departure: {
      marchId: string;
      now: Date;
      arrivesAt: Date;
      travelSeconds: number;
      marchSpeed: number;
      siegeExpiresAt: Date | null;
      marchMomentum: MarchMomentum | null;
    };

    try {
      departure = await this.db.transaction(async (tx: any) => {
        await tx
          .select({ id: kingdoms.id })
          .from(kingdoms)
          .where(eq(kingdoms.id, kingdomId))
          .for("update");
        await MarchService.assertCommandersFree(
          tx,
          kingdomId,
          lieutenantId ? [commanderId, lieutenantId] : [commanderId],
        );
        await this.deductTroops(tx, kingdomId, troopRequest);

        const {
          speed: marchSpeed,
          standingSpeedPercent,
          kit: marchKit,
        } = await this.calculateMarchSpeed(
          tx,
          resolved,
          kingdomId,
          { commanderId, lieutenantId },
          marchTarget,
        );
        const travelSeconds = Math.max(
          MIN_TRAVEL_SECONDS,
          distance / marchSpeed,
        );
        const now = new Date();
        const arrivesAt = new Date(now.getTime() + travelSeconds * 1000);
        const momentumClock = momentumProfile(marchKit);
        const marchMomentum: MarchMomentum | null = momentumClock
          ? { ...momentumClock, since: now.toISOString() }
          : null;
        const siegeExpiresAt = targetKingdomId
          ? new Date(arrivesAt.getTime() + SIEGE_DEFEND_WINDOW_SECONDS * 1000)
          : null;

        const [inserted] = await tx
          .insert(marches)
          .values({
            attackerKingdomId: kingdomId,
            targetKingdomId: targetKingdomId ?? null,
            targetNpcId: resolvedTargetNpcId,
            targetNodeId: resolvedTargetNodeId,
            targetAllianceBuildingId: resolvedTargetAllianceBuildingId,
            followMarchId: resolvedFollowMarchId,
            commander: commanderId,
            lieutenant: lieutenantId ?? null,
            type: resolvedTargetNodeId
              ? "gather"
              : resolvedTargetAllianceBuildingId
                ? "build"
                : "attack",
            status: "marching",
            startX,
            startY,
            endX: aimX,
            endY: aimY,
            pathPoints: effectivePathPoints
              ? JSON.stringify(effectivePathPoints)
              : null,
            speedUnitsPerSecond: marchSpeed,
            standingSpeedPercent,
            standoffRadius: marchStandoffRadius,
            holdRange: marchHoldRange,
            departedAt: now,
            arrivesAt,
            siegeExpiresAt,
            momentum: marchMomentum,
          })
          .returning({ id: marches.id });

        const newMarchId: string = inserted?.id ?? "";

        const marchTroopRows = resolved
          .filter((troop) => troop.requested > 0)
          .map((troop) => ({
            marchId: newMarchId,
            troopId: troop.troopId,
            count: troop.requested,
            woundedCount: 0,
          }));

        if (marchTroopRows.length > 0) {
          await tx.insert(marchTroops).values(marchTroopRows);
        }

        return {
          marchId: newMarchId,
          now,
          arrivesAt,
          travelSeconds,
          marchSpeed,
          siegeExpiresAt,
          marchMomentum,
        };
      });
    } catch (err: any) {
      const code = err?.code ?? err?.cause?.code;
      if (code === "23505") throw new Error("COMMANDER_BUSY");
      throw err;
    }
    const {
      marchId: newMarchId,
      now,
      arrivesAt,
      travelSeconds,
      marchSpeed,
      siegeExpiresAt,
      marchMomentum,
    } = departure;
    if (marchMomentum) registerMomentum(newMarchId, marchMomentum);

    roomRegistry.broadcastMarchStarted({
      id: newMarchId,
      attackerKingdomId: kingdomId,
      targetKingdomId: targetKingdomId ?? null,
      targetNodeId: resolvedTargetNodeId,
      followMarchId: resolvedFollowMarchId,
      targetNpcId: resolvedTargetNpcId,
      targetAllianceBuildingId: resolvedTargetAllianceBuildingId,
      commanderId,
      commanderMarchIconKey,
      lieutenantId: lieutenantId ?? null,
      status: "marching",
      troops: resolved
        .filter((troop) => troop.requested > 0)
        .map((troop) => ({
          troopId: troop.troopId,
          name: troop.name,
          type: troop.type,
          faction: troop.faction,
          tier: troop.tier,
          count: troop.requested,
          woundedCount: 0,
          attackRange: troop.attackRange,
        })),
      startX,
      startY,
      endX: aimX,
      endY: aimY,
      pathPoints: effectivePathPoints
        ? JSON.stringify(effectivePathPoints)
        : null,
      standoffRadius: marchStandoffRadius,
      departedAt: now,
      arrivesAt,
      returnsAt: null,
    });

    if (kingdom.playerId) {
      const updatedTroops = await new TroopService(this.db).getKingdomTroops(
        kingdomId,
      );
      roomRegistry.sendKingdomTroopsChanged(
        kingdom.playerId,
        kingdomId,
        updatedTroops,
      );
    }

    scheduleMarchArrival(newMarchId, arrivesAt);

    return {
      marchId: newMarchId,
      travelSeconds,
      arrivesAt,
      siegeExpiresAt,
      marchSpeed,
      distance: Math.round(distance * 100) / 100,
    };
  }

  private async assertNodeUnlocked(
    kingdomId: string,
    node: { category: string; data: unknown },
  ): Promise<void> {
    if (node.category !== "wild" || !isWildNodeData(node.data)) return;
    const requirement = node.data.requires;
    if (!requirement) return;
    const levels = await kingdomBuildingLevels(this.db, kingdomId);
    if (unmetRequirement(levels, { [requirement.building]: requirement.level }))
      throw new Error("BUILDING_REQUIRED");
  }

  private async releaseOccupiedNode(marchId: string) {
    const [released] = await this.db
      .update(nodes)
      .set({ occupiedByMarchId: null })
      .where(eq(nodes.occupiedByMarchId, marchId))
      .returning({ id: nodes.id, mapX: nodes.mapX, mapY: nodes.mapY });

    if (released) {
      roomRegistry.broadcastNodeOccupancyChanged({
        nodeId: released.id,
        occupiedByMarchId: null,
        occupantKingdomId: null,
        occupantKingdomName: null,
        occupantPlayerName: null,
        mapX: released.mapX,
        mapY: released.mapY,
      });
    }
  }

  private calculateDistance(x1: number, y1: number, x2: number, y2: number) {
    return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
  }

  private calculatePathLength(points: { x: number; y: number }[]) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += this.calculateDistance(
        points[i - 1]?.x ?? 0,
        points[i - 1]?.y ?? 0,
        points[i]?.x ?? 0,
        points[i]?.y ?? 0,
      );
    }
    return total;
  }

  private async calculateMarchSpeed(
    executor: DB,
    troops: { requested: number; speed: number }[],
    kingdomId: string,
    leadership: MarchLeadership,
    target: MarchTarget | null,
  ) {
    let slowest = Infinity;
    for (const troop of troops) {
      if (troop.requested > 0 && troop.speed < slowest) slowest = troop.speed;
    }
    const baseSpeed = slowest;
    if (!Number.isFinite(baseSpeed) || baseSpeed <= 0) {
      throw new Error("INVALID_MARCH_SPEED");
    }

    const kit = await commanderKit(executor, kingdomId, leadership);
    const multiplier = Math.max(
      MIN_MARCH_SPEED_MULTIPLIER,
      marchStatMultiplier(kit, "marchSpeed", target),
    );
    return {
      speed: baseSpeed * multiplier,
      standingSpeedPercent: (multiplier - 1) * 100,
      kit,
    };
  }

  private async resolveTroopRequest(
    kingdomId: string,
    troopRequest: Record<string, number>,
  ): Promise<
    {
      troopId: string;
      type: "infantry" | "cavalry" | "archer" | "spearmen" | "siege";
      name: string;
      faction: "orc" | "human" | "dwarf";
      tier: number;
      requested: number;
      owned: number;
      speed: number;
      power: number;
      attackRange: number;
    }[]
  > {
    const ids = Object.keys(troopRequest);
    if (ids.length === 0) throw new Error("NO_TROOPS_SELECTED");

    const rows = await this.db
      .select({
        troopId: kingdomTroops.troopId,
        owned: kingdomTroops.count,
      })
      .from(kingdomTroops)
      .where(
        and(
          eq(kingdomTroops.kingdomId, kingdomId),
          inArray(kingdomTroops.troopId, ids),
        ),
      );
    const catalog = await requireTroopEntries(
      this.db,
      rows.map((row) => row.troopId),
    );
    const rowsByTroopId = new Map(rows.map((row) => [row.troopId, row]));
    return ids.map((troopId) => {
      const requested = troopRequest[troopId] ?? 0;
      const row = rowsByTroopId.get(troopId);
      if (!row || row.owned < requested) throw new Error("NOT_ENOUGH_TROOPS");
      const entry = catalog.get(troopId)!;
      return {
        troopId: row.troopId,
        type: entry.type,
        name: entry.name,
        faction: entry.faction,
        tier: entry.tier,
        requested,
        owned: row.owned,
        speed: entry.speed,
        power: entry.power,
        attackRange: entry.attackRange,
      };
    });
  }

  static async assertCommandersFree(
    executor: Pick<DB, "select">,
    kingdomId: string,
    commanderIds: string[],
  ): Promise<void> {
    const busy = await executor
      .select({ id: marches.id })
      .from(marches)
      .where(
        and(
          eq(marches.attackerKingdomId, kingdomId),
          ne(marches.status, "arrived"),
          or(
            inArray(marches.commander, commanderIds),
            inArray(marches.lieutenant, commanderIds),
          ),
        ),
      )
      .limit(1);
    if (busy.length > 0) throw new Error("COMMANDER_BUSY");
  }

  private async resolveMarchCommanders(
    kingdomId: string,
    commanderId: string | undefined,
    lieutenantId: string | undefined,
  ): Promise<string> {
    if (!commanderId) throw new Error("NO_COMMANDER");
    if (lieutenantId && lieutenantId === commanderId)
      throw new Error("INVALID_COMMANDER");

    const ids = lieutenantId ? [commanderId, lieutenantId] : [commanderId];

    const owned = await this.db
      .select({
        commanderId: kingdomCommanders.commanderId,
        marchIconKey: commanders.marchIconKey,
      })
      .from(kingdomCommanders)
      .innerJoin(commanders, eq(commanders.id, kingdomCommanders.commanderId))
      .where(
        and(
          eq(kingdomCommanders.kingdomId, kingdomId),
          inArray(kingdomCommanders.commanderId, ids),
        ),
      );
    const ownedSet = new Set(owned.map((row) => row.commanderId));
    for (const id of ids) {
      if (!ownedSet.has(id)) throw new Error("COMMANDER_NOT_OWNED");
    }

    await MarchService.assertCommandersFree(this.db, kingdomId, ids);

    return (
      owned.find((row) => row.commanderId === commanderId)?.marchIconKey ?? ""
    );
  }

  private async deductTroops(
    tx: any,
    kingdomId: string,
    troopRequest: Record<string, number>,
  ) {
    const entries = Object.entries(troopRequest).filter(
      ([, count]) => count > 0,
    );
    if (entries.length === 0) return;

    const values = sql.join(
      entries.map(([troopId, count]) => sql`(${troopId}::uuid, ${count}::int)`),
      sql`, `,
    );

    const result = await tx.execute(sql`
      UPDATE kingdom_troops AS kt SET
        count = kt.count - v.amount,
        updated_at = now()
      FROM (VALUES ${values}) AS v(troop_id, amount)
      WHERE kt.kingdom_id = ${kingdomId}
        AND kt.troop_id = v.troop_id
        AND kt.count >= v.amount
    `);

    if ((result?.rowCount ?? 0) !== entries.length) {
      throw new Error("NOT_ENOUGH_TROOPS");
    }
  }

  async moveMarch(input: MoveMarchInput) {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const result = await this.tryMoveMarch(input);
      if (result) return result;
    }
    throw new Error("INVALID_STATUS");
  }

  private async tryMoveMarch(input: MoveMarchInput) {
    const {
      marchId,
      kingdomId,
      playerId,
      endX,
      endY,
      pathPoints,
      targetKingdomId,
      targetNodeId,
    } = input;

    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    const march = await this.db.query.marches.findFirst({
      where: and(
        eq(marches.id, marchId),
        eq(marches.attackerKingdomId, kingdomId),
      ),
    });
    if (!march) throw new Error("MARCH_NOT_FOUND");

    if (!MOVABLE_STATUSES.includes(march.status)) {
      throw new Error("INVALID_STATUS");
    }

    const current = this.calculateCurrentMarchPosition(march);

    let aimX = endX;
    let aimY = endY;
    let effectivePathPoints = pathPoints;
    if (targetKingdomId) {
      const targetKingdom = await this.db.query.kingdoms.findFirst({
        where: eq(kingdoms.id, targetKingdomId),
      });
      if (!targetKingdom) throw new Error("KINGDOM_NOT_FOUND");
      if (await areAllied(this.db, march.attackerKingdomId, targetKingdomId)) {
        throw new Error("INVALID_TARGET");
      }
      const standoff = MarchService.applyStandoff(
        current,
        { x: targetKingdom.mapX, y: targetKingdom.mapY },
        march.standoffRadius + KINGDOM_STANDOFF_RADIUS,
      );
      aimX = standoff.x;
      aimY = standoff.y;
      effectivePathPoints = undefined;
    } else if (targetNodeId) {
      const targetNode = await this.db.query.nodes.findFirst({
        where: eq(nodes.id, targetNodeId),
      });
      if (!targetNode) throw new Error("TARGET_NOT_FOUND");
      if (targetNode.status !== "active") throw new Error("TARGET_GONE");
      if (
        targetNode.occupiedByMarchId &&
        targetNode.occupiedByMarchId !== march.id
      )
        throw new Error("NODE_OCCUPIED");
      await this.assertNodeUnlocked(kingdomId, targetNode);
      aimX = targetNode.mapX;
      aimY = targetNode.mapY;
      effectivePathPoints = undefined;
    }
    const nodeTarget = targetKingdomId ? null : (targetNodeId ?? null);

    const normalizedPath = this.normalizePath(
      current,
      { x: aimX, y: aimY },
      effectivePathPoints,
    );
    const distance = this.calculatePathLength(normalizedPath);
    if (distance < MIN_MARCH_DISTANCE) throw new Error("TOO_CLOSE");

    const { speed, multiplier: paceMultiplier } = MarchService.paceOf(march);
    const travelSeconds = Math.max(MIN_TRAVEL_SECONDS, distance / speed);
    const now = new Date();
    const departure = departurePlan(march, now, false);
    const arrivesAt = new Date(
      departure.departAt.getTime() + travelSeconds * 1000,
    );

    const siegeExpiresAt = targetKingdomId
      ? new Date(arrivesAt.getTime() + SIEGE_DEFEND_WINDOW_SECONDS * 1000)
      : null;

    const storedPath = effectivePathPoints
      ? JSON.stringify(effectivePathPoints)
      : null;

    const moved = await this.rerouteMarch(march, {
      startX: current.x,
      startY: current.y,
      endX: aimX,
      endY: aimY,
      pathPoints: storedPath,
      targetKingdomId: targetKingdomId ?? null,
      followMarchId: null,
      targetNpcId: null,
      targetNodeId: nodeTarget,
      targetAllianceBuildingId: null,
      status: "marching",
      stance: "normal",
      ...departure.formationFields,
      departedAt: departure.departAt,
      arrivesAt,
      returnsAt: null,
      siegeExpiresAt,
      paceMultiplier,
      pacedLegDepartedAt: departure.departAt,
    });
    if (!moved) return null;
    cancelMarchSchedule(marchId);
    scheduleMarchArrival(marchId, arrivesAt);

    roomRegistry.broadcastMarchMoved({
      id: marchId,
      attackerKingdomId: kingdomId,
      targetKingdomId: targetKingdomId ?? null,
      targetNodeId: nodeTarget,
      followMarchId: null,
      targetNpcId: null,
      targetAllianceBuildingId: null,
      status: "marching",
      stance: "normal",
      ...departure.formationFields,
      startX: current.x,
      startY: current.y,
      endX: aimX,
      endY: aimY,
      pathPoints: storedPath,
      standoffRadius: march.standoffRadius,
      departedAt: departure.departAt,
      arrivesAt,
      returnsAt: null,
    });
    if (!samePace(paceMultiplier, combatSpeedMultiplier(march.id)))
      await this.ensurePace(march.id);
    await this.releaseOccupiedNode(march.id);

    return {
      marchId,
      travelSeconds,
      arrivesAt,
      distance: Math.round(distance * 100) / 100,
    };
  }

  private calculateCurrentMarchPosition(march: {
    status: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints: string | null;
    departedAt: Date;
    arrivesAt: Date;
  }): { x: number; y: number } {
    return MarchService.computeCurrentPosition(march);
  }

  async carryLoad(march: {
    id: string;
    attackerKingdomId: string;
    commander: string | null;
    lieutenant: string | null;
  }): Promise<number> {
    const troops = await loadMarchTroops(this.db, march.id);
    const baseLoad = troops.reduce((sum, row) => sum + row.count * row.load, 0);
    const kit = await commanderKit(this.db, march.attackerKingdomId, {
      commanderId: march.commander,
      lieutenantId: march.lieutenant,
    });
    return (
      baseLoad * marchStatMultiplier(kit, "troopLoadCapacity", "resource_node")
    );
  }

  static gatheredSoFar(
    march: {
      gatherStartedAt: Date | null;
      gatherRatePerHour: number | null;
      gatherTarget: number | null;
    },
    atMs: number = Date.now(),
  ): number {
    if (
      !march.gatherStartedAt ||
      !march.gatherRatePerHour ||
      !march.gatherTarget
    ) {
      return 0;
    }
    const elapsedHours =
      Math.max(0, atMs - march.gatherStartedAt.getTime()) /
      MILLISECONDS_PER_HOUR;
    return Math.min(
      march.gatherTarget,
      Math.floor(march.gatherRatePerHour * elapsedHours),
    );
  }

  private async materialUpgradeChance(march: MarchRow): Promise<number> {
    if (!march.gatherStartedAt) return 0;
    const kit = await commanderKit(this.db, march.attackerKingdomId, {
      commanderId: march.commander,
      lieutenantId: march.lieutenant,
    });
    return resolveStatPercent(kit, "materialUpgradeChance", "resource_node");
  }

  private async settleHarvest(
    tx: Tx,
    march: MarchRow,
    upgradeChancePercent: number,
  ): Promise<Settlement> {
    const settled: Settlement = {
      cargoAmount: march.cargoAmount,
      cargoMaterials: march.cargoMaterials,
      fields: {},
    };
    if (!march.gatherStartedAt) return settled;

    const harvest = march.targetNodeId
      ? await harvestLocked(
          tx,
          march.targetNodeId,
          MarchService.gatheredSoFar(march),
        )
      : null;
    if (harvest) {
      settled.cargoAmount = march.cargoAmount + harvest.taken;
      settled.cargoMaterials = mergeMaterials(
        march.cargoMaterials,
        rollMaterials(
          harvest.subtype,
          harvest.tier,
          materialRolls(march.cargoAmount, settled.cargoAmount),
          upgradeChancePercent,
          this.random,
        ),
      );
    }
    settled.fields = {
      ...CLEARED_GATHER,
      cargoAmount: settled.cargoAmount,
      cargoMaterials: settled.cargoMaterials,
    };
    return settled;
  }

  private async rerouteMarch(
    march: MarchRow,
    route: MarchUpdate,
  ): Promise<boolean> {
    const upgradeChance = await this.materialUpgradeChance(march);
    let vacatedBuilding: AllianceBuildingRow | null = null;
    try {
      await this.db.transaction(async (tx) => {
        const settled = await this.settleHarvest(tx, march, upgradeChance);
        const updated = await tx
          .update(marches)
          .set({ ...route, ...settled.fields })
          .where(MarchService.untouchedSince(march))
          .returning({ id: marches.id });
        if (updated.length === 0) throw new LostRace();
        if (march.targetAllianceBuildingId && march.status === "garrisoned") {
          vacatedBuilding = await foldAllianceBuilding(
            tx,
            march.targetAllianceBuildingId,
          );
        }
      });
    } catch (error) {
      if (error instanceof LostRace) return false;
      throw error;
    }
    const vacated = vacatedBuilding as AllianceBuildingRow | null;
    if (vacated) {
      try {
        await publishAllianceBuilding(this.db, vacated);
      } catch (error) {
        console.error(
          `[MarchService] could not publish building ${vacated.id}:`,
          error,
        );
      }
    }
    return true;
  }

  async overrunTarget(
    march: MarchRow,
    through: { x: number; y: number },
    nowMs: number,
    overrunDistance: number = WEDGE_OVERRUN_DISTANCE,
  ): Promise<boolean> {
    const current = MarchService.computeCurrentPosition(march, nowMs);
    let directionX = through.x - current.x;
    let directionY = through.y - current.y;
    let length = Math.hypot(directionX, directionY);
    if (length < 1e-6) {
      const heading = MarchService.currentHeading(march, nowMs);
      if (heading === null) return false;
      directionX = Math.cos(heading);
      directionY = Math.sin(heading);
      length = 1;
    }
    const endX = through.x + (directionX / length) * overrunDistance;
    const endY = through.y + (directionY / length) * overrunDistance;
    const distance = Math.hypot(endX - current.x, endY - current.y);
    const { speed, multiplier: paceMultiplier } = MarchService.paceOf(march);
    const now = new Date(nowMs);
    const arrivesAt = new Date(
      nowMs + Math.max(MIN_TRAVEL_SECONDS, distance / speed) * 1000,
    );
    const moved = await this.rerouteMarch(march, {
      startX: current.x,
      startY: current.y,
      endX,
      endY,
      pathPoints: null,
      targetKingdomId: null,
      followMarchId: null,
      targetNpcId: null,
      status: "marching",
      departedAt: now,
      arrivesAt,
      returnsAt: null,
      paceMultiplier,
      pacedLegDepartedAt: now,
    });
    if (!moved) return false;
    cancelMarchSchedule(march.id);
    scheduleMarchArrival(march.id, arrivesAt);
    roomRegistry.broadcastMarchMoved({
      id: march.id,
      attackerKingdomId: march.attackerKingdomId,
      targetKingdomId: null,
      followMarchId: null,
      targetNpcId: null,
      status: "marching",
      stance: march.stance,
      formation: march.formation,
      formationPhase: march.formationPhase,
      formationPhaseEndsAt: march.formationPhaseEndsAt,
      formationFacing: march.formationFacing,
      startX: current.x,
      startY: current.y,
      endX,
      endY,
      pathPoints: null,
      standoffRadius: march.standoffRadius,
      departedAt: now,
      arrivesAt,
      returnsAt: null,
    });
    return true;
  }

  async recallBuildMarch(marchId: string): Promise<boolean> {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const march = await this.db.query.marches.findFirst({
        where: eq(marches.id, marchId),
      });
      if (!march) return false;
      const isBuildMarch =
        march.status === "garrisoned" ||
        (march.status === "marching" &&
          march.targetAllianceBuildingId !== null);
      if (!isBuildMarch) return false;
      if (await this.executeRecall(march, "returning")) return true;
    }
    return false;
  }

  async completeGathering(marchId: string): Promise<void> {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const march = await this.db.query.marches.findFirst({
        where: eq(marches.id, marchId),
      });
      if (!march || march.status !== "gathering") return;
      if (await isWorkingWild(this.db, march)) {
        await new WildService(this.db).gather(marchId);
        return;
      }
      if (
        march.gatherEndsAt &&
        march.gatherEndsAt.getTime() > Date.now() + GATHER_EARLY_TOLERANCE_MS
      )
        return;
      if (await this.executeRecall(march, "returning")) return;
    }
    throw new Error(`MARCH_CONTENDED: could not finish gathering ${marchId}`);
  }

  async surrenderCargo(
    marchId: string,
    recipientKingdomId: string | null,
  ): Promise<Plunder | null> {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const march = await this.db.query.marches.findFirst({
        where: eq(marches.id, marchId),
      });
      if (!march) return null;
      const upgradeChance = await this.materialUpgradeChance(march);
      try {
        return await this.db.transaction(async (tx) => {
          const settled = await this.settleHarvest(tx, march, upgradeChance);
          const updated = await tx
            .update(marches)
            .set({
              ...CLEARED_GATHER,
              cargoAmount: 0,
              cargoResource: null,
              cargoMaterials: {},
            })
            .where(MarchService.untouchedSince(march))
            .returning({ id: marches.id });
          if (updated.length === 0) throw new LostRace();
          if (settled.cargoAmount <= 0 || !isResourceKey(march.cargoResource))
            return null;
          if (recipientKingdomId) {
            await creditKingdomResource(
              tx,
              recipientKingdomId,
              march.cargoResource,
              settled.cargoAmount,
            );
            await grantMaterials(
              tx,
              recipientKingdomId,
              settled.cargoMaterials,
            );
          }
          return {
            resource: march.cargoResource,
            amount: settled.cargoAmount,
            materials: settled.cargoMaterials,
          };
        });
      } catch (error) {
        if (!(error instanceof LostRace)) throw error;
      }
    }
    return null;
  }

  async refitGathering(marchId: string): Promise<void> {
    const march = await this.db.query.marches.findFirst({
      where: eq(marches.id, marchId),
    });
    if (!march || march.status !== "gathering") return;
    if (await isWorkingWild(this.db, march)) {
      scheduleGatherComplete(marchId, march.gatherEndsAt ?? new Date());
      return;
    }
    if (
      !march.gatherStartedAt ||
      !march.gatherRatePerHour ||
      !isResourceKey(march.cargoResource)
    ) {
      scheduleGatherComplete(marchId, new Date());
      return;
    }
    const room =
      carryableAmount(await this.carryLoad(march), march.cargoResource) -
      march.cargoAmount;
    const target = Math.max(0, Math.min(march.gatherTarget ?? 0, room));
    if (target === march.gatherTarget && march.gatherEndsAt) {
      scheduleGatherComplete(marchId, march.gatherEndsAt);
      return;
    }
    const gatherEndsAt = new Date(
      march.gatherStartedAt.getTime() +
        (target / march.gatherRatePerHour) * MILLISECONDS_PER_HOUR,
    );
    const [refitted] = await this.db
      .update(marches)
      .set({ gatherTarget: target, gatherEndsAt })
      .where(MarchService.untouchedSince(march))
      .returning({ id: marches.id });
    scheduleGatherComplete(marchId, refitted ? gatherEndsAt : new Date());
  }

  static untouchedSince(march: MarchRow): SQL {
    const gatherStartedAt = march.gatherStartedAt?.toISOString() ?? null;
    return and(
      MarchService.unchangedSince(march, [march.status]),
      eq(marches.cargoAmount, march.cargoAmount),
      sql`date_trunc('milliseconds', ${marches.gatherStartedAt}) IS NOT DISTINCT FROM ${gatherStartedAt}::timestamp`,
      sql`${marches.gatherTarget} IS NOT DISTINCT FROM ${march.gatherTarget}::integer`,
    )!;
  }

  static unchangedSince(
    march: {
      id: string;
      departedAt: Date;
      formationPhase?: string;
      formationPhaseEndsAt?: Date | null;
    },
    statuses: readonly MarchStatus[],
  ): SQL {
    const conditions: SQL[] = [
      eq(marches.id, march.id),
      inArray(marches.status, [...statuses]),
      sql`date_trunc('milliseconds', ${marches.departedAt}) = ${march.departedAt.toISOString()}::timestamp`,
    ];
    if (march.formationPhase !== undefined) {
      conditions.push(eq(marches.formationPhase, march.formationPhase));
      conditions.push(
        march.formationPhaseEndsAt
          ? sql`date_trunc('milliseconds', ${marches.formationPhaseEndsAt}) = ${march.formationPhaseEndsAt.toISOString()}::timestamp`
          : sql`${marches.formationPhaseEndsAt} IS NULL`,
      );
    }
    return and(...conditions)!;
  }

  static currentHeading(
    march: Parameters<typeof MarchService.remainingRoute>[0],
    atTimeMs: number,
  ): number | null {
    const route = MarchService.remainingRoute(march, atTimeMs);
    for (const point of [...route.middle, { x: march.endX, y: march.endY }]) {
      const dx = point.x - route.start.x;
      const dy = point.y - route.start.y;
      if (Math.hypot(dx, dy) > 1e-6) return Math.atan2(dy, dx);
    }
    return null;
  }

  static movingHeading(
    march: Parameters<typeof MarchService.remainingRoute>[0],
    atTimeMs: number,
  ): number | null {
    if (!PACED_STATUSES.includes(march.status as MarchStatus)) return null;
    if (march.departedAt.getTime() > atTimeMs) return null;
    if (march.arrivesAt.getTime() <= atTimeMs) return null;
    return MarchService.currentHeading(march, atTimeMs);
  }

  static lastHeading(march: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathPoints: string | null;
  }): number | null {
    const points = [
      { x: march.startX, y: march.startY },
      ...(MarchService.parseStoredPathStatic(march.pathPoints) ?? []),
      { x: march.endX, y: march.endY },
    ];
    for (let index = points.length - 1; index > 0; index--) {
      const to = points[index]!;
      const from = points[index - 1]!;
      if (Math.hypot(to.x - from.x, to.y - from.y) > 1e-6) {
        return Math.atan2(to.y - from.y, to.x - from.x);
      }
    }
    return null;
  }

  static computeCurrentPosition(
    march: {
      status: string;
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      pathPoints: string | null;
      departedAt: Date;
      arrivesAt: Date;
    },
    atTimeMs: number = Date.now(),
  ): { x: number; y: number } {
    if (march.status === "holding" || march.status === "garrisoned") {
      return { x: march.endX, y: march.endY };
    }

    const total = march.arrivesAt.getTime() - march.departedAt.getTime();
    const elapsed = Math.min(
      total,
      Math.max(0, atTimeMs - march.departedAt.getTime()),
    );
    const t = total > 0 ? elapsed / total : 1;

    const path = MarchService.normalizePathStatic(
      { x: march.startX, y: march.startY },
      { x: march.endX, y: march.endY },
      MarchService.parseStoredPathStatic(march.pathPoints),
    );

    const segLengths: number[] = [];
    let totalLen = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i]!;
      const b = path[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      segLengths.push(len);
      totalLen += len;
    }
    if (totalLen === 0) return { x: march.startX, y: march.startY };

    const targetDist = t * totalLen;
    let traveled = 0;
    for (let i = 0; i < segLengths.length; i++) {
      const seg = segLengths[i]!;
      if (traveled + seg >= targetDist) {
        const segT = seg === 0 ? 0 : (targetDist - traveled) / seg;
        const a = path[i]!;
        const b = path[i + 1]!;
        return {
          x: a.x + (b.x - a.x) * segT,
          y: a.y + (b.y - a.y) * segT,
        };
      }
      traveled += seg;
    }
    return { x: march.endX, y: march.endY };
  }

  private normalizePath(
    start: { x: number; y: number },
    end: { x: number; y: number },
    middle: { x: number; y: number }[] | undefined | null,
  ): { x: number; y: number }[] {
    return MarchService.normalizePathStatic(start, end, middle);
  }

  private parseStoredPath(
    raw: string | null,
  ): { x: number; y: number }[] | null {
    return MarchService.parseStoredPathStatic(raw);
  }

  static paceOf(march: { id: string; speedUnitsPerSecond: number }): {
    speed: number;
    multiplier: number;
  } {
    const base = march.speedUnitsPerSecond > 0 ? march.speedUnitsPerSecond : 1;
    const multiplier = combatSpeedMultiplier(march.id);
    return { speed: base * multiplier, multiplier };
  }

  static legMultiplier(march: {
    departedAt: Date;
    paceMultiplier: number;
    pacedLegDepartedAt: Date | null;
  }): number {
    return march.pacedLegDepartedAt &&
      march.pacedLegDepartedAt.getTime() === march.departedAt.getTime()
      ? march.paceMultiplier
      : 1;
  }

  async retimeLeg(
    march: PacedLeg,
    multiplier: number,
    nowMs: number,
  ): Promise<RetimeResult> {
    if (!PACED_STATUSES.includes(march.status)) return "not_moving";
    if (march.arrivesAt.getTime() <= nowMs) return "not_moving";
    if (
      !march.pathPoints &&
      march.startX === march.endX &&
      march.startY === march.endY
    )
      return "not_moving";

    const awaitingDeparture = march.departedAt.getTime() > nowMs;
    const route = MarchService.remainingRoute(
      march,
      awaitingDeparture ? march.departedAt.getTime() : nowMs,
    );
    const departedAt = awaitingDeparture ? march.departedAt : new Date(nowMs);
    const pathPoints = awaitingDeparture
      ? march.pathPoints
      : route.middle.length > 0
        ? JSON.stringify(route.middle)
        : null;
    const base = march.speedUnitsPerSecond > 0 ? march.speedUnitsPerSecond : 1;
    const seconds = Math.max(
      MIN_TRAVEL_SECONDS,
      route.length / (base * multiplier),
    );
    const endsAt = new Date(departedAt.getTime() + seconds * 1000);
    const returning = march.returnsAt !== null;

    const updated = await this.db
      .update(marches)
      .set({
        startX: route.start.x,
        startY: route.start.y,
        pathPoints,
        departedAt,
        arrivesAt: endsAt,
        ...(returning ? { returnsAt: endsAt } : {}),
        paceMultiplier: multiplier,
        pacedLegDepartedAt: departedAt,
      })
      .where(
        and(
          MarchService.unchangedSince(
            {
              id: march.id,
              departedAt: march.departedAt,
              formationPhase: march.formationPhase,
              formationPhaseEndsAt: march.formationPhaseEndsAt,
            },
            [march.status as MarchStatus],
          ),
          sql`date_trunc('milliseconds', ${marches.arrivesAt}) = ${march.arrivesAt.toISOString()}::timestamp`,
          sql`${marches.endX} = ${march.endX}::real`,
          sql`${marches.endY} = ${march.endY}::real`,
          sql`${marches.startX} = ${march.startX}::real`,
          sql`${marches.startY} = ${march.startY}::real`,
          sql`${marches.pathPoints} IS NOT DISTINCT FROM ${march.pathPoints}`,
        ),
      )
      .returning({ id: marches.id });
    if (updated.length === 0) return "stale";

    cancelMarchSchedule(march.id);
    if (returning) scheduleMarchReturn(march.id, endsAt);
    else scheduleMarchArrival(march.id, endsAt);
    roomRegistry.broadcastMarchRetimed({
      id: march.id,
      startX: route.start.x,
      startY: route.start.y,
      pathPoints,
      departedAt,
      arrivesAt: endsAt,
      returnsAt: returning ? endsAt : null,
    });
    return "retimed";
  }

  async ensurePace(marchId: string): Promise<boolean> {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const [march] = await this.db
        .select(PACED_LEG_COLUMNS)
        .from(marches)
        .where(eq(marches.id, marchId));
      if (!march) return true;
      const wanted = combatSpeedMultiplier(marchId);
      if (samePace(MarchService.legMultiplier(march), wanted)) return true;
      if ((await this.retimeLeg(march, wanted, Date.now())) !== "stale")
        return true;
    }
    return false;
  }

  async restoreAllPaces(): Promise<void> {
    const now = Date.now();
    const carrying = await this.db
      .select({ id: marches.id, momentum: marches.momentum })
      .from(marches)
      .where(and(isNotNull(marches.momentum), ne(marches.status, "arrived")));
    for (const march of carrying)
      if (march.momentum) registerMomentum(march.id, march.momentum);

    const paced = await this.db
      .select(PACED_LEG_COLUMNS)
      .from(marches)
      .where(
        and(
          or(ne(marches.paceMultiplier, 1), isNotNull(marches.momentum)),
          inArray(marches.status, [...PACED_STATUSES]),
        ),
      );
    for (const march of paced) {
      const wanted = combatSpeedMultiplier(march.id, now);
      if (samePace(MarchService.legMultiplier(march), wanted)) continue;
      await this.retimeLeg(march, wanted, now);
    }
  }

  async saveMomentum(marchId: string, momentum: MarchMomentum): Promise<void> {
    await this.db
      .update(marches)
      .set({ momentum })
      .where(and(eq(marches.id, marchId), isNotNull(marches.momentum)));
  }

  static remainingRoute(
    march: {
      status: string;
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      pathPoints: string | null;
      departedAt: Date;
      arrivesAt: Date;
    },
    atTimeMs: number,
  ): {
    start: { x: number; y: number };
    middle: { x: number; y: number }[];
    end: { x: number; y: number };
    length: number;
  } {
    const end = { x: march.endX, y: march.endY };
    const start = MarchService.computeCurrentPosition(march, atTimeMs);
    const path = MarchService.normalizePathStatic(
      { x: march.startX, y: march.startY },
      end,
      MarchService.parseStoredPathStatic(march.pathPoints),
    );

    const total = march.arrivesAt.getTime() - march.departedAt.getTime();
    const elapsed = Math.min(
      total,
      Math.max(0, atTimeMs - march.departedAt.getTime()),
    );
    const fraction = total > 0 ? elapsed / total : 1;
    let pathLength = 0;
    for (let index = 0; index < path.length - 1; index++)
      pathLength += Math.hypot(
        path[index + 1]!.x - path[index]!.x,
        path[index + 1]!.y - path[index]!.y,
      );
    const travelled = fraction * pathLength;

    const middle: { x: number; y: number }[] = [];
    let walked = 0;
    for (let index = 0; index < path.length - 1; index++) {
      const from = path[index]!;
      const to = path[index + 1]!;
      walked += Math.hypot(to.x - from.x, to.y - from.y);
      if (walked > travelled && index + 1 < path.length - 1) middle.push(to);
    }

    let length = 0;
    let previous = start;
    for (const point of [...middle, end]) {
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
      previous = point;
    }
    return { start, middle, end, length };
  }

  static normalizePathStatic(
    start: { x: number; y: number },
    end: { x: number; y: number },
    middle: { x: number; y: number }[] | undefined | null,
  ): { x: number; y: number }[] {
    const ENDPOINT_EPS = 0.01;
    const path: { x: number; y: number }[] = [start];
    if (middle) {
      for (const p of middle) {
        if (Math.hypot(p.x - start.x, p.y - start.y) < ENDPOINT_EPS) continue;
        if (Math.hypot(p.x - end.x, p.y - end.y) < ENDPOINT_EPS) continue;
        path.push(p);
      }
    }
    path.push(end);
    return path;
  }

  static reachableStandoff(
    from: { x: number; y: number },
    to: { x: number; y: number },
    contact: number,
    holdRange: number,
  ): number {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    return Math.min(
      contact + holdRange,
      Math.max(contact, distance - MIN_MARCH_DISTANCE),
    );
  }

  static applyStandoff(
    from: { x: number; y: number },
    to: { x: number; y: number },
    standoff: number,
  ): { x: number; y: number } {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= standoff || dist === 0) return { x: from.x, y: from.y };
    const t = (dist - standoff) / dist;
    return { x: from.x + dx * t, y: from.y + dy * t };
  }

  static parseStoredPathStatic(
    raw: string | null,
  ): { x: number; y: number }[] | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      return parsed.filter(
        (p: any) =>
          typeof p?.x === "number" &&
          typeof p?.y === "number" &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.y),
      );
    } catch {
      return null;
    }
  }

  async recallMarch({
    kingdomId,
    marchId,
    playerId,
  }: {
    kingdomId: string;
    marchId: string;
    playerId: string;
  }) {
    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const march = await this.db.query.marches.findFirst({
        where: and(
          eq(marches.id, marchId),
          eq(marches.attackerKingdomId, kingdomId),
        ),
      });
      if (!march) throw new Error("MARCH_NOT_FOUND");
      if (!RECALLABLE_STATUSES.includes(march.status)) {
        throw new Error("INVALID_STATUS");
      }

      if (await this.executeRecall(march, "returning")) return;
    }
    throw new Error("INVALID_STATUS");
  }

  async forceRecallDefeatedMarch(marchId: string): Promise<void> {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const march = await this.db.query.marches.findFirst({
        where: eq(marches.id, marchId),
      });
      if (!march || !RECALLABLE_STATUSES.includes(march.status)) return;
      if (await this.executeRecall(march, "broken")) return;
    }
    console.error(`[MarchService] could not force-recall march ${marchId}`);
  }

  async setMarchFormation({
    kingdomId,
    marchId,
    playerId,
    formation,
    facing,
  }: {
    kingdomId: string;
    marchId: string;
    playerId: string;
    formation: string;
    facing?: number | null;
  }) {
    if (formation !== NO_FORMATION && !isFormationKey(formation)) {
      throw new Error("UNKNOWN_FORMATION");
    }

    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    const march = await this.db.query.marches.findFirst({
      where: and(
        eq(marches.id, marchId),
        eq(marches.attackerKingdomId, kingdomId),
      ),
    });
    if (!march) throw new Error("MARCH_NOT_FOUND");

    const now = new Date();
    const mobile = holdsWhileMoving(
      formation === NO_FORMATION
        ? effectiveFormation(march, now.getTime()).key
        : formation,
    );
    const stationaryStatuses: MarchStatus[] = mobile
      ? ["holding", "battling", "marching"]
      : ["holding", "battling"];
    if (!stationaryStatuses.includes(march.status)) {
      throw new Error("INVALID_STATUS");
    }
    const moving =
      march.status !== "holding" &&
      (march.startX !== march.endX ||
        march.startY !== march.endY ||
        Boolean(march.pathPoints)) &&
      march.arrivesAt.getTime() > now.getTime();
    if (moving && !mobile) throw new Error("MARCH_MOVING");

    let fields: Partial<typeof marches.$inferInsert>;
    if (formation === NO_FORMATION) {
      const unforming = unformingFields(march, now);
      if (!unforming) return { marchId, ...formationWire(march) };
      fields = unforming;
    } else {
      if (effectiveFormation(march, now.getTime()).phase !== "none") {
        throw new Error("FORMATION_BUSY");
      }
      const rule = FORMATIONS[formation];
      const rows = await loadMarchTroops(this.db, march.id);
      if (!formationSupported(formation, rows)) {
        throw new Error("FORMATION_NOT_AVAILABLE");
      }
      const heading = MarchService.lastHeading(march);
      const chosenFacing =
        typeof facing === "number" && Number.isFinite(facing)
          ? facing
          : (heading ?? march.formationFacing);
      fields = {
        formation,
        formationPhase: "forming",
        formationPhaseEndsAt: new Date(now.getTime() + rule.formSeconds * 1000),
        formationFacing: chosenFacing,
        followMarchId: null,
        targetNpcId: null,
      };
    }

    const [updated] = await this.db
      .update(marches)
      .set(fields)
      .where(MarchService.unchangedSince(march, stationaryStatuses))
      .returning();
    if (!updated) throw new Error("INVALID_STATUS");
    roomRegistry.broadcastMarchFormationChanged(
      march.id,
      formationWire(updated),
    );
    return { marchId, ...formationWire(updated) };
  }

  async setMarchStance({
    kingdomId,
    marchId,
    playerId,
    stance,
  }: {
    kingdomId: string;
    marchId: string;
    playerId: string;
    stance: "normal" | "blockade";
  }) {
    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    const march = await this.db.query.marches.findFirst({
      where: and(
        eq(marches.id, marchId),
        eq(marches.attackerKingdomId, kingdomId),
      ),
    });
    if (!march) throw new Error("MARCH_NOT_FOUND");
    if (march.status !== "holding") throw new Error("INVALID_STATUS");

    if (march.stance !== stance) {
      const updated = await this.db
        .update(marches)
        .set({ stance })
        .where(MarchService.unchangedSince(march, ["holding"]))
        .returning({ id: marches.id });
      if (updated.length === 0) throw new Error("INVALID_STATUS");

      roomRegistry.broadcastMarchMoved({
        id: march.id,
        attackerKingdomId: march.attackerKingdomId,
        targetKingdomId: null,
        status: march.status,
        stance,
        startX: march.startX,
        startY: march.startY,
        endX: march.endX,
        endY: march.endY,
        pathPoints: null,
        standoffRadius: march.standoffRadius,
        departedAt: march.departedAt,
        arrivesAt: march.arrivesAt,
        returnsAt: null,
      });
    }

    return { marchId, stance };
  }

  private async executeRecall(
    march: typeof marches.$inferSelect,
    status: "returning" | "broken",
  ): Promise<boolean> {
    const kingdom = await this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, march.attackerKingdomId),
    });
    if (!kingdom) throw new Error("KINGDOM_NOT_FOUND");

    const current = this.calculateCurrentMarchPosition(march);

    const newStartX = current.x;
    const newStartY = current.y;
    const newEndX = kingdom.mapX;
    const newEndY = kingdom.mapY;

    const distance = Math.sqrt(
      (newEndX - newStartX) ** 2 + (newEndY - newStartY) ** 2,
    );
    const { speed, multiplier: paceMultiplier } = MarchService.paceOf(march);
    const returnSeconds = distance / speed;
    const now = new Date();
    const departure = departurePlan(march, now, status === "broken");
    const returnsAt = new Date(
      departure.departAt.getTime() + returnSeconds * 1000,
    );

    const recalled = await this.rerouteMarch(march, {
      status,
      stance: "normal",
      ...departure.formationFields,
      startX: newStartX,
      startY: newStartY,
      endX: newEndX,
      endY: newEndY,
      pathPoints: null,
      followMarchId: null,
      targetNpcId: null,
      targetNodeId: null,
      targetAllianceBuildingId: null,
      departedAt: departure.departAt,
      arrivesAt: returnsAt,
      returnsAt,
      siegeExpiresAt: null,
      paceMultiplier,
      pacedLegDepartedAt: departure.departAt,
    });
    if (!recalled) return false;
    cancelMarchSchedule(march.id);
    scheduleMarchReturn(march.id, returnsAt);

    roomRegistry.broadcastMarchMoved({
      id: march.id,
      attackerKingdomId: march.attackerKingdomId,
      targetKingdomId: null,
      targetNodeId: null,
      followMarchId: null,
      targetNpcId: null,
      targetAllianceBuildingId: null,
      status,
      stance: "normal",
      ...departure.formationFields,
      startX: newStartX,
      startY: newStartY,
      endX: newEndX,
      endY: newEndY,
      pathPoints: null,
      standoffRadius: march.standoffRadius,
      departedAt: departure.departAt,
      arrivesAt: returnsAt,
      returnsAt,
    });
    if (!samePace(paceMultiplier, combatSpeedMultiplier(march.id)))
      await this.ensurePace(march.id);
    await this.releaseOccupiedNode(march.id);
    return true;
  }

  async followMarch(input: FollowMarchInput) {
    for (let attempt = 0; attempt < MARCH_WRITE_ATTEMPTS; attempt++) {
      const result = await this.tryFollowMarch(input);
      if (result) return result;
    }
    throw new Error("INVALID_STATUS");
  }

  private async tryFollowMarch(input: FollowMarchInput) {
    const {
      marchId,
      kingdomId,
      playerId,
      targetMarchId = null,
      targetNpcId = null,
    } = input;

    if (!targetMarchId && !targetNpcId) throw new Error("INVALID_TARGET");
    if (marchId === targetMarchId) throw new Error("INVALID_TARGET");

    const ownsKingdom = await this.db.query.kingdoms.findFirst({
      where: and(eq(kingdoms.id, kingdomId), eq(kingdoms.playerId, playerId)),
    });
    if (!ownsKingdom) throw new Error("NOT_OWNER");

    const march = await this.db.query.marches.findFirst({
      where: and(
        eq(marches.id, marchId),
        eq(marches.attackerKingdomId, kingdomId),
      ),
    });
    if (!march) throw new Error("MARCH_NOT_FOUND");

    if (!FOLLOWABLE_STATUSES.includes(march.status)) {
      throw new Error("INVALID_STATUS");
    }

    const target = targetMarchId
      ? await this.db.query.marches.findFirst({
          where: eq(marches.id, targetMarchId),
        })
      : targetNpcId
        ? await this.db.query.npcs.findFirst({
            where: eq(npcs.id, targetNpcId),
          })
        : null;

    if (!target) throw new Error("TARGET_NOT_FOUND");

    if (
      targetMarchId &&
      "attackerKingdomId" in target &&
      (target.attackerKingdomId === kingdomId ||
        (await areAllied(this.db, kingdomId, target.attackerKingdomId)))
    ) {
      throw new Error("INVALID_TARGET");
    }
    if (
      target.status === "arrived" ||
      target.status === "defeated" ||
      target.status === "garrisoned"
    )
      throw new Error("TARGET_GONE");

    const current = MarchService.computeCurrentPosition(march);
    let targetPos: { x: number; y: number };
    let targetRadius: number;

    if ("attackerKingdomId" in target) {
      targetPos = MarchService.computeCurrentPosition(target);
      targetRadius = target.standoffRadius;
    } else {
      targetPos = { x: target.mapX, y: target.mapY };
      targetRadius = target.standoffRadius;
    }

    const aim = MarchService.applyStandoff(
      current,
      targetPos,
      MarchService.reachableStandoff(
        current,
        targetPos,
        march.standoffRadius + targetRadius,
        march.holdRange,
      ),
    );

    const distance = Math.hypot(aim.x - current.x, aim.y - current.y);
    const { speed, multiplier: paceMultiplier } = MarchService.paceOf(march);
    const travelSeconds = Math.max(MIN_TRAVEL_SECONDS, distance / speed);
    const now = new Date();
    const departure = departurePlan(march, now, false);
    const arrivesAt = new Date(
      departure.departAt.getTime() + travelSeconds * 1000,
    );

    const followed = await this.rerouteMarch(march, {
      startX: current.x,
      startY: current.y,
      endX: aim.x,
      endY: aim.y,
      pathPoints: null,
      targetKingdomId: null,
      targetNodeId: null,
      targetAllianceBuildingId: null,
      followMarchId: targetMarchId ?? null,
      targetNpcId: targetNpcId ?? null,
      status: "marching",
      stance: "normal",
      ...departure.formationFields,
      departedAt: departure.departAt,
      arrivesAt,
      returnsAt: null,
      siegeExpiresAt: null,
      paceMultiplier,
      pacedLegDepartedAt: departure.departAt,
    });
    if (!followed) return null;
    cancelMarchSchedule(marchId);
    scheduleMarchArrival(marchId, arrivesAt);

    roomRegistry.broadcastMarchMoved({
      id: marchId,
      attackerKingdomId: kingdomId,
      targetKingdomId: null,
      targetNodeId: null,
      followMarchId: targetMarchId ?? null,
      targetNpcId: targetNpcId ?? null,
      targetAllianceBuildingId: null,
      status: "marching",
      stance: "normal",
      ...departure.formationFields,
      startX: current.x,
      startY: current.y,
      endX: aim.x,
      endY: aim.y,
      pathPoints: null,
      standoffRadius: march.standoffRadius,
      departedAt: departure.departAt,
      arrivesAt,
      returnsAt: null,
    });
    if (!samePace(paceMultiplier, combatSpeedMultiplier(march.id)))
      await this.ensurePace(march.id);
    await this.releaseOccupiedNode(march.id);

    return {
      marchId,
      targetMarchId,
      targetNpcId,
      arrivesAt,
      distance: Math.round(distance * 100) / 100,
    };
  }
}
