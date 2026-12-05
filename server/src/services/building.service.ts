import {
  CONSTRUCT_CONFIG,
  getUnmetConstructRequirement,
  getUnmetRequirement,
  isDecoration,
  MAX_BUILDING_COUNT,
  maxLevelOf,
  UPGRADE_CONFIG,
  type UpgradeCost,
} from "../config/building.config.js";
import {
  BUILDING_CATALOG,
  snapToGrid,
  validatePlacement,
} from "../config/building-placement.config.js";
import type { DB } from "../db/index.js";
import { buildings, kingdoms } from "../db/schema.js";
import { eq, and, gte, sql } from "drizzle-orm";
import { roomRegistry } from "../registry/room.registry.js";
import {
  cancelBuildingSchedule,
  scheduleBuildingCompletion,
} from "../schedulers/building.scheduler.js";
import { buildResourceSnapshot } from "./resource-snapshot.js";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export class BuildingService {
  constructor(private readonly db: DB) {}

  async getBuildings(kingdomId: string) {
    return this.db.query.buildings.findMany({
      where: eq(buildings.kingdomId, kingdomId),
    });
  }

  private async pushResources(kingdomId: string) {
    const kingdom = await this.db.query.kingdoms.findFirst({
      where: eq(kingdoms.id, kingdomId),
    });
    if (kingdom) {
      roomRegistry.sendKingdomResources(
        kingdom.playerId,
        buildResourceSnapshot(kingdom),
      );
    }
  }

  async placeBuilding(
    kingdomId: string,
    buildingType: string,
    x: number,
    z: number,
    rotationStep: number,
  ) {
    const cost = CONSTRUCT_CONFIG[buildingType];
    if (!cost) throw new Error("INVALID_BUILDING_TYPE");

    const now = new Date();
    const finishesAt = new Date(now.getTime() + cost.durationSeconds * 1000);

    const [created] = await this.db.transaction(async (tx) => {
      const kingdom = await this.lockKingdom(tx, kingdomId);
      const existing = await tx
        .select()
        .from(buildings)
        .where(eq(buildings.kingdomId, kingdomId));

      this.assertRequirementsMet(existing, buildingType, 1);

      this.assertUnderBuildingCap(existing, buildingType);

      this.assertConstructRequirementsMet(existing, buildingType);

      this.assertAffordable(kingdom, cost);

      const spot = this.assertPlacement(existing, buildingType, x, z, rotationStep);

      await this.spendResources(tx, kingdomId, cost, now);

      return tx
        .insert(buildings)
        .values({
          kingdomId,
          type: buildingType as any,
          level: 0,
          x: spot.x,
          z: spot.z,
          rotation: rotationStep,
          isUpgrading: true,
          upgradeStartedAt: now,
          upgradeFinishesAt: finishesAt,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    });

    if (created) scheduleBuildingCompletion(created.id, finishesAt);

    await this.pushResources(kingdomId);

    return { building: created, finishesAt, cost };
  }

  async moveBuilding(
    kingdomId: string,
    buildingId: string,
    x: number,
    z: number,
    rotationStep: number,
  ) {
    const now = new Date();
    const [moved] = await this.db.transaction(async (tx) => {
      await this.lockKingdom(tx, kingdomId);
      const existing = await tx
        .select()
        .from(buildings)
        .where(eq(buildings.kingdomId, kingdomId));

      const index = existing.findIndex((b) => b.id === buildingId);
      if (index < 0) throw new Error("BUILDING_NOT_FOUND");
      const building = existing[index]!;

      const spot = this.assertPlacement(existing, building.type, x, z, rotationStep, index);

      return tx
        .update(buildings)
        .set({ x: spot.x, z: spot.z, rotation: rotationStep, updatedAt: now })
        .where(eq(buildings.id, buildingId))
        .returning();
    });

    return { building: moved };
  }

  async demolishBuilding(kingdomId: string, buildingId: string) {
    const [removed] = await this.db.transaction(async (tx) => {
      await this.lockKingdom(tx, kingdomId);
      const [building] = await tx
        .select()
        .from(buildings)
        .where(
          and(eq(buildings.id, buildingId), eq(buildings.kingdomId, kingdomId)),
        );
      if (!building) throw new Error("BUILDING_NOT_FOUND");
      if (!isDecoration(building.type)) throw new Error("CANNOT_DEMOLISH");

      return tx.delete(buildings).where(eq(buildings.id, buildingId)).returning();
    });

    if (removed) cancelBuildingSchedule(removed.id);
    return { buildingId };
  }

  async startUpgrade(kingdomId: string, buildingId: string) {
    const now = new Date();

    const result = await this.db.transaction(async (tx) => {
      const kingdom = await this.lockKingdom(tx, kingdomId);
      const existing = await tx
        .select()
        .from(buildings)
        .where(eq(buildings.kingdomId, kingdomId));

      const building = existing.find((b) => b.id === buildingId);
      if (!building) throw new Error("BUILDING_NOT_FOUND");

      if (building.isUpgrading) throw new Error("ALREADY_UPGRADING");
      if (building.level >= maxLevelOf(building.type)) throw new Error("MAX_LEVEL");

      const nextLevel = building.level + 1;
      const cost = UPGRADE_CONFIG[building.type]?.[nextLevel];
      if (!cost) throw new Error("NO_UPGRADE_CONFIG");

      this.assertRequirementsMet(existing, building.type, nextLevel);

      this.assertAffordable(kingdom, cost);

      const finishesAt = new Date(now.getTime() + cost.durationSeconds * 1000);

      await this.spendResources(tx, kingdomId, cost, now);

      await tx
        .update(buildings)
        .set({
          isUpgrading: true,
          upgradeStartedAt: now,
          upgradeFinishesAt: finishesAt,
          updatedAt: now,
        })
        .where(eq(buildings.id, building.id));

      return {
        buildingId: building.id,
        buildingType: building.type,
        currentLevel: building.level,
        nextLevel,
        finishesAt,
        cost,
      };
    });

    scheduleBuildingCompletion(result.buildingId, result.finishesAt);

    await this.pushResources(kingdomId);

    return result;
  }

  private assertPlacement(
    existing: { type: string; x: number; z: number; rotation: number }[],
    buildingType: string,
    x: number,
    z: number,
    rotationStep: number,
    ignoreIndex: number = -1,
  ): { x: number; z: number } {
    const footprint = BUILDING_CATALOG[buildingType];
    if (!footprint) throw new Error("INVALID_BUILDING_TYPE");
    const spot = snapToGrid(footprint, x, z, rotationStep);
    const failure = validatePlacement(
      existing.map((b) => ({
        buildingId: b.type,
        x: b.x,
        z: b.z,
        rotationStep: b.rotation,
      })),
      buildingType,
      spot.x,
      spot.z,
      rotationStep,
      ignoreIndex,
    );
    if (failure === "unknown_building") throw new Error("INVALID_BUILDING_TYPE");
    if (failure === "out_of_bounds") throw new Error("OUT_OF_BOUNDS");
    if (failure === "overlaps_existing") throw new Error("OVERLAPS_EXISTING");
    return spot;
  }

  private async lockKingdom(tx: Tx, kingdomId: string) {
    const [kingdom] = await tx
      .select()
      .from(kingdoms)
      .where(eq(kingdoms.id, kingdomId))
      .for("update");
    if (!kingdom) throw new Error("KINGDOM_NOT_FOUND");
    return kingdom;
  }

  private async spendResources(
    tx: Tx,
    kingdomId: string,
    cost: UpgradeCost,
    now: Date,
  ) {
    const spent = await tx
      .update(kingdoms)
      .set({
        food: sql`${kingdoms.food} - ${cost.food}`,
        wood: sql`${kingdoms.wood} - ${cost.wood}`,
        stone: sql`${kingdoms.stone} - ${cost.stone}`,
        gold: sql`${kingdoms.gold} - ${cost.gold}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(kingdoms.id, kingdomId),
          gte(kingdoms.food, cost.food),
          gte(kingdoms.wood, cost.wood),
          gte(kingdoms.stone, cost.stone),
          gte(kingdoms.gold, cost.gold),
        ),
      )
      .returning({ id: kingdoms.id });

    if (spent.length === 0) throw new Error("NOT_ENOUGH_RESOURCES");
  }

  private assertRequirementsMet(
    existing: { type: string; level: number }[],
    buildingType: string,
    targetLevel: number,
  ) {
    const unmet = getUnmetRequirement(buildingType, targetLevel, existing);
    if (unmet) {
      console.log(
        `[BuildingService] ${buildingType} -> L${targetLevel} blocked: ${unmet}`,
      );
      throw new Error("REQUIREMENTS_NOT_MET");
    }
  }

  private assertConstructRequirementsMet(
    existing: { type: string; level: number }[],
    buildingType: string,
  ) {
    const targetCount =
      existing.filter((b) => b.type === buildingType).length + 1;

    const unmet = getUnmetConstructRequirement(
      buildingType,
      targetCount,
      existing,
    );
    if (unmet) {
      console.log(
        `[BuildingService] ${buildingType} #${targetCount} construction blocked: ${unmet}`,
      );
      throw new Error("REQUIREMENTS_NOT_MET");
    }
  }

  private assertUnderBuildingCap(
    existing: { type: string }[],
    buildingType: string,
  ) {
    const max = MAX_BUILDING_COUNT[buildingType];
    if (max === undefined) return;
    const count = existing.filter((b) => b.type === buildingType).length;
    if (count >= max) {
      console.log(
        `[BuildingService] ${buildingType} construction blocked: ${count}/${max} already built`,
      );
      throw new Error("BUILDING_LIMIT_REACHED");
    }
  }

  private assertAffordable(
    kingdom: { food: number; wood: number; stone: number; gold: number },
    cost: UpgradeCost,
  ) {
    if (kingdom.food < cost.food) throw new Error("NOT_ENOUGH_FOOD");
    if (kingdom.wood < cost.wood) throw new Error("NOT_ENOUGH_WOOD");
    if (kingdom.stone < cost.stone) throw new Error("NOT_ENOUGH_STONE");
    if (kingdom.gold < cost.gold) throw new Error("NOT_ENOUGH_GOLD");
  }
}
