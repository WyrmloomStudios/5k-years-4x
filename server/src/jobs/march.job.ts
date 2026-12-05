import { db, type DB } from "../db/index.js";

type DbExecutor = Pick<DB, "select" | "insert">;
import {
  allianceBuildings,
  allianceMembers,
  marches,
  kingdomTroops,
  kingdoms,
  nodes,
} from "../db/schema.js";
import {
  foldAllianceBuilding,
  publishAllianceBuilding,
} from "../services/alliance-building-progress.js";
import { areAllied } from "../services/alliance-relations.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { loadMarchTroops } from "../db/march-troop.helpers.js";
import { withdrawMarchFromBattle } from "../services/battle.service.js";
import { roomRegistry } from "../registry/room.registry.js";
import { TroopService } from "../services/troop.service.js";
import { MarchService } from "../services/march.service.js";
import { scheduleGatherComplete } from "../schedulers/march.scheduler.js";
import {
  carryableAmount,
  isResourceKey,
  MILLISECONDS_PER_HOUR,
} from "../config/gathering.config.js";
import type { ResourceNodeData } from "../config/resource-node.config.js";
import { isWildNodeData } from "../config/wild.config.js";
import {
  creditKingdomResource,
  grantMaterials,
  pushKingdomResources,
} from "../services/kingdom-resources.js";

const TIMER_EARLY_TOLERANCE_MS = 50;
const RETURN_ATTEMPTS = 3;

export async function handleMarchArrival(marchId: string) {
  console.log(`[MarchJob] March ${marchId} arriving`);

  const march = await db.query.marches.findFirst({
    where: eq(marches.id, marchId),
  });

  if (!march || march.status !== "marching") return;
  if (march.arrivesAt.getTime() > Date.now() + TIMER_EARLY_TOLERANCE_MS) {
    return;
  }

  const stillMarching = MarchService.unchangedSince(march, ["marching"]);

  if (march.targetAllianceBuildingId) {
    const buildingId = march.targetAllianceBuildingId;
    const outcome = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(marches)
        .set({ status: "garrisoned" })
        .where(stillMarching)
        .returning({ id: marches.id });
      if (!claimed) return null;

      const [member] = await tx
        .select({ allianceId: allianceMembers.allianceId })
        .from(allianceMembers)
        .innerJoin(kingdoms, eq(kingdoms.playerId, allianceMembers.playerId))
        .where(eq(kingdoms.id, march.attackerKingdomId))
        .for("share", { of: allianceMembers });
      const [building] = await tx
        .select({ allianceId: allianceBuildings.allianceId })
        .from(allianceBuildings)
        .where(eq(allianceBuildings.id, buildingId))
        .for("update");
      const admitted =
        Boolean(building && member) &&
        building!.allianceId === member!.allianceId;
      if (!admitted) {
        await tx
          .update(marches)
          .set({ status: "holding", targetAllianceBuildingId: null })
          .where(eq(marches.id, march.id));
        return { folded: null };
      }
      return { folded: await foldAllianceBuilding(tx, buildingId) };
    });
    if (!outcome) return;

    if (outcome.folded) {
      roomRegistry.broadcastMarchUpdated(marchId, "garrisoned");
      await publishAllianceBuilding(db, outcome.folded);
      console.log(
        `[MarchJob] March ${marchId} garrisoned in alliance building ${buildingId}`,
      );
      return;
    }
    roomRegistry.broadcastMarchUpdated(marchId, "holding");
    return;
  }

  if (march.targetNodeId) {
    const targetNodeId = march.targetNodeId;
    const carryLoad = await new MarchService(db).carryLoad(march);
    const claimed = await db.transaction(async (tx) => {
      const [gathering] = await tx
        .update(marches)
        .set({ status: "gathering" })
        .where(stillMarching)
        .returning({ id: marches.id });
      if (!gathering) return null;

      const [node] = await tx
        .update(nodes)
        .set({ occupiedByMarchId: march.id })
        .where(
          and(
            eq(nodes.id, targetNodeId),
            eq(nodes.status, "active"),
            isNull(nodes.occupiedByMarchId),
          ),
        )
        .returning({
          id: nodes.id,
          category: nodes.category,
          mapX: nodes.mapX,
          mapY: nodes.mapY,
          data: nodes.data,
        });
      if (!node) {
        await tx
          .update(marches)
          .set({ status: "holding", targetNodeId: null })
          .where(eq(marches.id, march.id));
        return { node: null, gatherEndsAt: null };
      }

      if (node.category === "wild" && isWildNodeData(node.data)) {
        const startedAt = new Date();
        const gatherEndsAt = new Date(
          startedAt.getTime() + node.data.gatherSeconds * 1000,
        );
        await tx
          .update(marches)
          .set({
            gatherStartedAt: startedAt,
            gatherEndsAt,
            gatherRatePerHour: null,
            gatherTarget: null,
            cargoResource: null,
          })
          .where(eq(marches.id, march.id));
        return { node, gatherEndsAt };
      }

      const nodeData = node.data as ResourceNodeData;
      const resource = isResourceKey(nodeData.resourceKey)
        ? nodeData.resourceKey
        : null;
      const room = resource
        ? carryableAmount(carryLoad, resource) - march.cargoAmount
        : 0;
      const target = Math.max(
        0,
        Math.min(room, Math.floor(nodeData.remainingAmount)),
      );
      const ratePerHour = Math.max(1, nodeData.gatherRate);
      const startedAt = new Date();
      const gatherEndsAt = new Date(
        startedAt.getTime() + (target / ratePerHour) * MILLISECONDS_PER_HOUR,
      );
      await tx
        .update(marches)
        .set({
          gatherStartedAt: startedAt,
          gatherEndsAt,
          gatherRatePerHour: ratePerHour,
          gatherTarget: target,
          cargoResource: resource,
        })
        .where(eq(marches.id, march.id));
      return { node, gatherEndsAt };
    });
    if (!claimed) return;

    const claimedNode = claimed.node;
    if (claimedNode && claimed.gatherEndsAt) {
      scheduleGatherComplete(marchId, claimed.gatherEndsAt);
      const occupantKingdom = await db.query.kingdoms.findFirst({
        where: eq(kingdoms.id, march.attackerKingdomId),
        columns: { name: true },
        with: { player: { columns: { username: true } } },
      });

      roomRegistry.broadcastMarchUpdated(marchId, "gathering");
      roomRegistry.broadcastNodeOccupancyChanged({
        nodeId: claimedNode.id,
        occupiedByMarchId: march.id,
        occupantKingdomId: march.attackerKingdomId,
        occupantKingdomName: occupantKingdom?.name ?? null,
        occupantPlayerName: occupantKingdom?.player?.username ?? null,
        mapX: claimedNode.mapX,
        mapY: claimedNode.mapY,
      });
      console.log(
        `[MarchJob] March ${marchId} gathering at node ${claimedNode.id}`,
      );
      return;
    }

    roomRegistry.broadcastMarchUpdated(marchId, "holding");
    return;
  }

  const allied =
    march.targetKingdomId &&
    (await areAllied(db, march.attackerKingdomId, march.targetKingdomId));

  const holding = await db
    .update(marches)
    .set(
      allied
        ? { status: "holding", targetKingdomId: null, siegeExpiresAt: null }
        : { status: "holding" },
    )
    .where(stillMarching)
    .returning({ id: marches.id });
  if (holding.length === 0) return;

  roomRegistry.broadcastMarchUpdated(marchId, "holding");
  console.log(`[MarchJob] March ${marchId} holding at destination`);
}

export async function handleGatherComplete(marchId: string) {
  await new MarchService(db).completeGathering(marchId);
}

export async function handleMarchReturn(marchId: string) {
  console.log(`[MarchJob] March ${marchId} returned home`);
  for (let attempt = 0; attempt < RETURN_ATTEMPTS; attempt++) {
    if ((await arriveHome(marchId)) === "done") return;
  }
  throw new Error(`MARCH_CONTENDED: could not bring march ${marchId} home`);
}

async function arriveHome(marchId: string): Promise<"done" | "retry"> {
  const march = await db.query.marches.findFirst({
    where: eq(marches.id, marchId),
  });

  if (!march || (march.status !== "returning" && march.status !== "broken"))
    return "done";
  const returnsAt = march.returnsAt ?? march.arrivesAt;
  if (returnsAt.getTime() > Date.now() + TIMER_EARLY_TOLERANCE_MS) {
    return "done";
  }

  await withdrawMarchFromBattle(marchId);

  const arrivedHome = await db.transaction(async (tx) => {
    const [arrived] = await tx
      .update(marches)
      .set({
        status: "arrived",
        cargoAmount: 0,
        cargoResource: null,
        cargoMaterials: {},
      })
      .where(
        and(
          MarchService.unchangedSince(march, ["returning", "broken"]),
          eq(marches.cargoAmount, march.cargoAmount),
        ),
      )
      .returning({ id: marches.id });
    if (!arrived) return false;

    await returnTroopsToKingdom(march, tx);
    if (isResourceKey(march.cargoResource)) {
      await creditKingdomResource(
        tx,
        march.attackerKingdomId,
        march.cargoResource,
        march.cargoAmount,
      );
    }
    await grantMaterials(tx, march.attackerKingdomId, march.cargoMaterials);
    return true;
  });
  if (!arrivedHome) return "retry";
  if (march.cargoAmount > 0)
    await pushKingdomResources(db, march.attackerKingdomId);

  roomRegistry.broadcastMarchRemoved(marchId);

  const kingdom = await db.query.kingdoms.findFirst({
    where: eq(kingdoms.id, march.attackerKingdomId),
    columns: { playerId: true },
  });
  if (kingdom?.playerId) {
    const troops = await new TroopService(db).getKingdomTroops(
      march.attackerKingdomId,
    );
    roomRegistry.sendKingdomTroopsChanged(
      kingdom.playerId,
      march.attackerKingdomId,
      troops,
    );
  }

  console.log(
    `[MarchJob] Troops returned to kingdom ${march.attackerKingdomId}`,
  );
  return "done";
}

async function returnTroopsToKingdom(
  march: {
    id: string;
    attackerKingdomId: string;
  },
  executor: DbExecutor = db,
) {
  const marchTroopRows = await loadMarchTroops(executor, march.id);
  const now = new Date();

  for (const row of marchTroopRows) {
    if (row.count <= 0 && row.woundedCount <= 0) continue;

    await executor
      .insert(kingdomTroops)
      .values({
        kingdomId: march.attackerKingdomId,
        troopId: row.troopId,
        count: row.count,
        woundedCount: row.woundedCount,
      })
      .onConflictDoUpdate({
        target: [kingdomTroops.kingdomId, kingdomTroops.troopId],
        set: {
          count: sql`${kingdomTroops.count} + ${row.count}`,
          woundedCount: sql`${kingdomTroops.woundedCount} + ${row.woundedCount}`,
          updatedAt: now,
        },
      });
  }
}
