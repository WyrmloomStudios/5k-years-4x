import { db } from "../db/index.js";
import { kingdoms, kingdomTroops, trainingQueues } from "../db/schema.js";
import { and, eq, sql } from "drizzle-orm";
import {
  findKingdomTroopRowByType,
  getCatalogTroopIdByType,
  type TroopTypeKey,
} from "../db/kingdom-troop.helpers.js";
import { recomputeKingdomPower } from "../services/kingdom-power.js";

export async function runTroopTrainingJobForQueue(queueId: string) {
  console.log(`[TroopJob] Completing queue ${queueId}`);

  const queue = await db.query.trainingQueues.findFirst({
    where: eq(trainingQueues.id, queueId),
  });

  if (!queue) {
    console.warn(`[TroopJob] Queue ${queueId} not found`);
    return;
  }

  if (queue.isCompleted) {
    console.warn(`[TroopJob] Queue ${queueId} already completed`);
    return;
  }

  const kingdom = await db.query.kingdoms.findFirst({
    where: eq(kingdoms.id, queue.kingdomId),
    columns: { faction: true },
  });
  if (!kingdom) {
    console.warn(`[TroopJob] Kingdom ${queue.kingdomId} not found`);
    return;
  }

  const now = new Date();
  const troopType = queue.troopType as TroopTypeKey;
  const troopId = await getCatalogTroopIdByType(db, kingdom.faction, troopType);
  if (!troopId) {
    console.warn(
      `[TroopJob] No catalog troop for faction ${kingdom.faction} type ${queue.troopType}`,
    );
    return;
  }

  const awarded = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(trainingQueues)
      .set({ isCompleted: true })
      .where(
        and(
          eq(trainingQueues.id, queueId),
          eq(trainingQueues.isCompleted, false),
        ),
      )
      .returning({ id: trainingQueues.id });
    if (!claimed) return false;

    const existing = await findKingdomTroopRowByType(
      tx,
      queue.kingdomId,
      kingdom.faction,
      troopType,
    );

    if (existing) {
      await tx
        .update(kingdomTroops)
        .set({
          count: sql`${kingdomTroops.count} + ${queue.count}`,
          updatedAt: now,
        })
        .where(eq(kingdomTroops.id, existing.kingdomTroopId));
    } else {
      await tx
        .insert(kingdomTroops)
        .values({
          kingdomId: queue.kingdomId,
          troopId,
          count: queue.count,
          woundedCount: 0,
        })
        .onConflictDoUpdate({
          target: [kingdomTroops.kingdomId, kingdomTroops.troopId],
          set: {
            count: sql`${kingdomTroops.count} + ${queue.count}`,
            updatedAt: now,
          },
        });
    }
    return true;
  });

  if (!awarded) {
    console.warn(`[TroopJob] Queue ${queueId} was completed by another run`);
    return;
  }

  console.log(
    `[TroopJob] +${queue.count} ${queue.troopType} added to kingdom ${queue.kingdomId}`,
  );

  await recomputeKingdomPower(db, queue.kingdomId);
}
