import type { DB } from "../db/index.js";
import {
  buildings,
  kingdoms,
  trainingQueues,
  kingdomTroops,
  troops,
  troopStats,
} from "../db/schema.js";
import { and, eq, sql } from "drizzle-orm";
import { scheduleTrainingCompletion } from "../schedulers/troop.scheduler.js";
import { roomRegistry } from "../registry/room.registry.js";
import { buildResourceSnapshot } from "./resource-snapshot.js";
import {
  BARRACKS_SPEED_MULTIPLIER,
  TROOP_CONFIG,
  MAX_QUEUE_SIZE,
} from "../config/troop.config.js";

export class TroopService {
  constructor(private readonly db: DB) {}

  async getKingdomTroops(kingdomId: string) {
    return this.db
      .select({
        id: kingdomTroops.id,
        kingdomId: kingdomTroops.kingdomId,
        troopId: kingdomTroops.troopId,
        type: troops.type,
        name: troops.name,
        faction: troops.faction,
        tier: troops.tier,
        iconKey: troops.iconKey,
        fullImageKey: troops.fullImageKey,
        count: kingdomTroops.count,
        woundedCount: kingdomTroops.woundedCount,
        attack: troopStats.attack,
        defense: troopStats.defense,
        health: troopStats.health,
        attackRange: troopStats.attackRange,
        load: troopStats.load,
        speed: troopStats.speed,
        power: troopStats.power,
        hitChance: troopStats.hitChance,
        evasionChance: troopStats.evasionChance,
        blockChance: troopStats.blockChance,
        critChance: troopStats.critChance,
        critDamage: troopStats.critDamage,
        updatedAt: kingdomTroops.updatedAt,
      })
      .from(kingdomTroops)
      .innerJoin(troops, eq(kingdomTroops.troopId, troops.id))
      .innerJoin(troopStats, eq(troops.troopStatsId, troopStats.id))
      .where(eq(kingdomTroops.kingdomId, kingdomId));
  }

  async getTrainingQueue(kingdomId: string) {
    return this.db
      .select()
      .from(trainingQueues)
      .where(
        and(
          eq(trainingQueues.kingdomId, kingdomId),
          eq(trainingQueues.isCompleted, false),
        ),
      );
  }

  async trainTroops(kingdomId: string, troopType: string, count: number) {
    if (count <= 0) throw new Error("INVALID_COUNT");

    const config = TROOP_CONFIG[troopType];
    if (!config) throw new Error("INVALID_TROOP_TYPE");

    const totalCost = {
      food: config.food * count,
      wood: config.wood * count,
      stone: config.stone * count,
      gold: config.gold * count,
    };

    const barracks = await this.db.query.buildings.findFirst({
      where: and(
        eq(buildings.kingdomId, kingdomId),
        eq(buildings.type, "barracks"),
      ),
    });

    const barracksLevel = barracks?.level ?? 1;
    const speedMultiplier = BARRACKS_SPEED_MULTIPLIER[barracksLevel] ?? 1.0;
    const totalSeconds = Math.floor(
      config.trainingSeconds * count * speedMultiplier,
    );

    const now = new Date();
    const finishesAt = new Date(now.getTime() + totalSeconds * 1000);

    let newQueueId = "";
    await this.db.transaction(async (tx) => {
      const [kingdom] = await tx
        .select()
        .from(kingdoms)
        .where(eq(kingdoms.id, kingdomId))
        .for("update");
      if (!kingdom) throw new Error("KINGDOM_NOT_FOUND");

      const activeQueue = await tx
        .select({ id: trainingQueues.id })
        .from(trainingQueues)
        .where(
          and(
            eq(trainingQueues.kingdomId, kingdomId),
            eq(trainingQueues.isCompleted, false),
          ),
        );
      if (activeQueue.length >= MAX_QUEUE_SIZE) throw new Error("QUEUE_FULL");

      if (kingdom.food < totalCost.food) throw new Error("NOT_ENOUGH_FOOD");
      if (kingdom.wood < totalCost.wood) throw new Error("NOT_ENOUGH_WOOD");
      if (kingdom.stone < totalCost.stone) throw new Error("NOT_ENOUGH_STONE");
      if (kingdom.gold < totalCost.gold) throw new Error("NOT_ENOUGH_GOLD");

      await tx
        .update(kingdoms)
        .set({
          food: sql`${kingdoms.food} - ${totalCost.food}`,
          wood: sql`${kingdoms.wood} - ${totalCost.wood}`,
          stone: sql`${kingdoms.stone} - ${totalCost.stone}`,
          gold: sql`${kingdoms.gold} - ${totalCost.gold}`,
          updatedAt: now,
        })
        .where(eq(kingdoms.id, kingdomId));

      const [inserted] = await tx
        .insert(trainingQueues)
        .values({
          kingdomId,
          troopType: troopType as any,
          count,
          startedAt: now,
          finishesAt,
        })
        .returning({ id: trainingQueues.id });

      newQueueId = inserted?.id ?? "";
    });

    if (newQueueId) {
      scheduleTrainingCompletion(newQueueId, finishesAt);
    }

    const updated = await this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdomId),
    });
    if (updated) {
      roomRegistry.sendKingdomResources(
        updated.playerId,
        buildResourceSnapshot(updated),
      );
    }

    return {
      troopType,
      count,
      barracksLevel,
      speedMultiplier,
      totalCost,
      finishesAt,
      durationSeconds: totalSeconds,
    };
  }
}
