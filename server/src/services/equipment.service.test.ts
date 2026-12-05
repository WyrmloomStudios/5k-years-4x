import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
import {
  commanders,
  kingdomCommanderEquipment,
  kingdomCommanders,
  kingdomInventory,
  kingdomTroops,
  marches,
  troops,
  troopStats,
  type GearAttributes,
  type SkillEffect,
} from "../db/schema.js";
import {
  linear,
  statBuff,
  statDebuff,
} from "../db/seeds/skill-effect.builders.js";
import { MIN_MARCH_SPEED_MULTIPLIER } from "../config/march.config.js";
import { AMMUNITION_SLOT_CAPACITY } from "../config/equipment.config.js";
import { cancelMarchSchedule } from "../schedulers/march.scheduler.js";
import { createItem, createKingdom, testDb } from "../test/db.js";
import { CommanderService } from "./commander.service.js";
import { forgetMomentum } from "./combat-speed.js";
import { EquipmentService } from "./equipment.service.js";
import { ItemService } from "./item.service.js";
import { MarchService } from "./march.service.js";
import { commanderKit, marchStatMultiplier } from "./skill-effect.js";

const equipment = new EquipmentService(testDb);
const commanderService = new CommanderService(testDb);
const itemService = new ItemService(testDb);
const marchService = new MarchService(testDb);
const sentMarchIds: string[] = [];
let troopId: string;
let seq = 0;

beforeAll(async () => {
  const [stats] = await testDb
    .insert(troopStats)
    .values({
      health: 100,
      attack: 10,
      defense: 10,
      load: 10,
      speed: 50,
      woodCost: 1,
      stoneCost: 1,
      goldCost: 1,
      foodCost: 1,
      trainingSeconds: 1,
    })
    .returning();
  const [troop] = await testDb
    .insert(troops)
    .values({
      name: "Gear Test Cavalry",
      faction: "human",
      type: "cavalry",
      tier: 5_000_000 + Math.floor(Math.random() * 1_000_000),
      troopStatsId: stats!.id,
    })
    .returning();
  troopId = troop!.id;
});

afterEach(() => {
  for (const marchId of sentMarchIds.splice(0)) {
    cancelMarchSchedule(marchId);
    forgetMomentum(marchId);
  }
});

function farSpot(): { mapX: number; mapY: number } {
  return {
    mapX: 300_000 + Math.floor(Math.random() * 1_000_000),
    mapY: 300_000 + Math.floor(Math.random() * 1_000_000),
  };
}

async function ownedCommander(kingdomId: string, level = 1) {
  const [commander] = await testDb
    .insert(commanders)
    .values({
      name: `Gear Test Cmdr ${++seq}_${Date.now()}`,
      type: ["cavalry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: [],
      strength: 10,
      dexterity: 10,
      agility: 10,
      intelligence: 10,
      siege: 10,
      leadership: 10,
    })
    .returning({ id: commanders.id });
  const [owned] = await testDb
    .insert(kingdomCommanders)
    .values({
      kingdomId,
      commanderId: commander!.id,
      marchIconKey: "x",
      level,
    })
    .returning({ id: kingdomCommanders.id });
  return { commanderId: commander!.id, kingdomCommanderId: owned!.id };
}

async function gearItem(
  slot: "weapon" | "armor" | "boots",
  attributes: GearAttributes,
  equipEffects: SkillEffect[],
  requiredLevel = 1,
) {
  return createItem({
    type: "equipment",
    equipmentSlot: slot,
    effect: null,
    attributes,
    equipEffects,
    requiredLevel,
  });
}

async function stock(kingdomId: string, itemId: string, quantity = 1) {
  await testDb.insert(kingdomInventory).values({ kingdomId, itemId, quantity });
}

async function heldCount(kingdomId: string, itemId: string): Promise<number> {
  const [row] = await testDb
    .select({ quantity: kingdomInventory.quantity })
    .from(kingdomInventory)
    .where(
      and(
        eq(kingdomInventory.kingdomId, kingdomId),
        eq(kingdomInventory.itemId, itemId),
      ),
    );
  return row?.quantity ?? 0;
}

async function wornIn(kingdomCommanderId: string) {
  return testDb
    .select({
      slot: kingdomCommanderEquipment.slot,
      itemId: kingdomCommanderEquipment.itemId,
    })
    .from(kingdomCommanderEquipment)
    .where(
      eq(kingdomCommanderEquipment.kingdomCommanderId, kingdomCommanderId),
    );
}

async function listed(kingdomId: string, kingdomCommanderId: string) {
  const [commander] = await commanderService.getKingdomCommanders(kingdomId, [
    kingdomCommanderId,
  ]);
  return commander!;
}

describe("equipping gear", () => {
  it("takes the piece out of inventory and puts it in its slot", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const sword = await gearItem("weapon", { strength: 3 }, [
      statBuff("cavalryAttack", linear(6)),
    ]);
    await stock(kingdom.id, sword.id, 2);

    await equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id);

    expect(await heldCount(kingdom.id, sword.id)).toBe(1);
    expect(await wornIn(owner.kingdomCommanderId)).toEqual([
      { slot: "weapon", itemId: sword.id },
    ]);
  });

  it("swaps the old piece back into inventory", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const oldSword = await gearItem("weapon", { strength: 1 }, []);
    const newSword = await gearItem("weapon", { strength: 5 }, []);
    await stock(kingdom.id, oldSword.id);
    await stock(kingdom.id, newSword.id);

    await equipment.equip(kingdom.id, owner.kingdomCommanderId, oldSword.id);
    await equipment.equip(kingdom.id, owner.kingdomCommanderId, newSword.id);

    expect(await heldCount(kingdom.id, oldSword.id)).toBe(1);
    expect(await heldCount(kingdom.id, newSword.id)).toBe(0);
    expect(await wornIn(owner.kingdomCommanderId)).toEqual([
      { slot: "weapon", itemId: newSword.id },
    ]);
  });

  it("re-equipping the piece already worn changes nothing", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const sword = await gearItem("weapon", {}, []);
    await stock(kingdom.id, sword.id);

    await equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id);
    await equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id);

    expect(await heldCount(kingdom.id, sword.id)).toBe(0);
    expect(await wornIn(owner.kingdomCommanderId)).toHaveLength(1);
  });

  it("unequips back into inventory, and refuses an empty slot", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const plate = await gearItem("armor", {}, []);
    await stock(kingdom.id, plate.id);
    await equipment.equip(kingdom.id, owner.kingdomCommanderId, plate.id);

    await equipment.unequip(kingdom.id, owner.kingdomCommanderId, "armor");

    expect(await heldCount(kingdom.id, plate.id)).toBe(1);
    expect(await wornIn(owner.kingdomCommanderId)).toEqual([]);
    await expect(
      equipment.unequip(kingdom.id, owner.kingdomCommanderId, "armor"),
    ).rejects.toThrow("SLOT_EMPTY");
  });

  it("refuses gear above the commander's level", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id, 4);
    const banner = await gearItem("armor", {}, [], 5);
    await stock(kingdom.id, banner.id);

    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, banner.id),
    ).rejects.toThrow("LEVEL_TOO_LOW");
    expect(await heldCount(kingdom.id, banner.id)).toBe(1);
  });

  it("refuses gear the kingdom does not hold", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const sword = await gearItem("weapon", {}, []);

    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id),
    ).rejects.toThrow("NOT_ENOUGH_ITEMS");
  });

  it("refuses items that are not equipment", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const crate = await createItem();
    await stock(kingdom.id, crate.id);

    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, crate.id),
    ).rejects.toThrow("ITEM_NOT_EQUIPPABLE");
  });

  it("refuses another kingdom's commander", async () => {
    const kingdom = await createKingdom();
    const stranger = await createKingdom();
    const owner = await ownedCommander(stranger.id);
    const sword = await gearItem("weapon", {}, []);
    await stock(kingdom.id, sword.id);

    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id),
    ).rejects.toThrow("KINGDOM_COMMANDER_NOT_FOUND");
  });

  it("refuses changes while the commander is out on a march", async () => {
    const kingdom = await createKingdom(undefined, farSpot());
    const owner = await ownedCommander(kingdom.id);
    const sword = await gearItem("weapon", {}, []);
    await stock(kingdom.id, sword.id);
    const now = new Date();
    await testDb.insert(marches).values({
      attackerKingdomId: kingdom.id,
      commander: owner.commanderId,
      type: "attack",
      status: "marching",
      startX: kingdom.mapX,
      startY: kingdom.mapY,
      endX: kingdom.mapX + 10,
      endY: kingdom.mapY,
      speedUnitsPerSecond: 1,
      standoffRadius: 1,
      departedAt: now,
      arrivesAt: new Date(now.getTime() + 60_000),
    });

    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, sword.id),
    ).rejects.toThrow("COMMANDER_BUSY");
    expect(await heldCount(kingdom.id, sword.id)).toBe(1);
  });
});

describe("what gear does to a commander", () => {
  it("adds flat attribute points on top of level scaling, never below zero", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const before = await listed(kingdom.id, owner.kingdomCommanderId);
    const cursed = await gearItem("weapon", { strength: 4, agility: -50 }, [
      statBuff("cavalryAttack", linear(6)),
      statDebuff("marchSpeed", linear(5)),
    ]);
    await stock(kingdom.id, cursed.id);

    await equipment.equip(kingdom.id, owner.kingdomCommanderId, cursed.id);
    const after = await listed(kingdom.id, owner.kingdomCommanderId);

    expect(after.strength).toBe(before.strength + 4);
    expect(after.agility).toBe(0);
    expect(after.gearAttributes).toEqual({ strength: 4, agility: -50 });
    expect(after.equipment).toEqual([
      expect.objectContaining({
        slot: "weapon",
        itemId: cursed.id,
        statLines: [
          { stat: "cavalryAttack", amount: 6 },
          { stat: "marchSpeed", amount: -5 },
        ],
      }),
    ]);
  });

  it("joins the commander's kit, raising and lowering army stats", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const spurs = await gearItem("boots", { strength: 3 }, [
      statBuff("cavalryAttack", linear(6)),
      statDebuff("cavalryDefense", linear(4)),
    ]);
    await stock(kingdom.id, spurs.id);
    await equipment.equip(kingdom.id, owner.kingdomCommanderId, spurs.id);

    const kit = await commanderKit(testDb, kingdom.id, {
      commanderId: owner.commanderId,
    });
    const worn = kit.find((entry) => entry.skillId === spurs.id);

    expect(worn).toMatchObject({ type: "passive", name: spurs.name });
    expect(worn!.attributes.strength).toBeCloseTo(13);
    expect(marchStatMultiplier(kit, "cavalryAttack")).toBeCloseTo(1.06);
    expect(marchStatMultiplier(kit, "cavalryDefense")).toBeCloseTo(0.96);
  });

  it("does not lend a lieutenant's gear to the march", async () => {
    const kingdom = await createKingdom();
    const lead = await ownedCommander(kingdom.id);
    const lieutenant = await ownedCommander(kingdom.id);
    const spurs = await gearItem("boots", {}, [
      statBuff("cavalryAttack", linear(6)),
    ]);
    await stock(kingdom.id, spurs.id);
    await equipment.equip(kingdom.id, lieutenant.kingdomCommanderId, spurs.id);

    const kit = await commanderKit(testDb, kingdom.id, {
      commanderId: lead.commanderId,
      lieutenantId: lieutenant.commanderId,
    });

    expect(kit.some((entry) => entry.skillId === spurs.id)).toBe(false);
  });

  it("shows its stat lines on the inventory detail", async () => {
    const kingdom = await createKingdom();
    const plate = await gearItem(
      "armor",
      { leadership: 3 },
      [
        statBuff("infantryDefense", linear(8)),
        statDebuff("marchSpeed", linear(5)),
      ],
      10,
    );
    await stock(kingdom.id, plate.id);

    const detail = await itemService.getInventoryItemDetail(
      kingdom.id,
      plate.id,
    );

    expect(detail).toMatchObject({
      requiredLevel: 10,
      attributes: { leadership: 3 },
      statLines: [
        { stat: "infantryDefense", amount: 8 },
        { stat: "marchSpeed", amount: -5 },
      ],
    });
  });
});

describe("loading ammunition", () => {
  async function ammunition(slot: "arrows" | "bolts", archerAttack: number) {
    return createItem({
      type: "ammunition",
      equipmentSlot: slot,
      effect: null,
      equipEffects: [statBuff("archerAttack", linear(archerAttack))],
    });
  }

  async function loadedIn(kingdomCommanderId: string) {
    return testDb
      .select({
        slot: kingdomCommanderEquipment.slot,
        itemId: kingdomCommanderEquipment.itemId,
        quantity: kingdomCommanderEquipment.quantity,
      })
      .from(kingdomCommanderEquipment)
      .where(
        eq(kingdomCommanderEquipment.kingdomCommanderId, kingdomCommanderId),
      );
  }

  it("moves a stack into the slot and tops it up", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const arrows = await ammunition("arrows", 3);
    await stock(kingdom.id, arrows.id, 500);

    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      200,
    );
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      50,
    );

    expect(await heldCount(kingdom.id, arrows.id)).toBe(250);
    expect(await loadedIn(owner.kingdomCommanderId)).toEqual([
      { slot: "arrows", itemId: arrows.id, quantity: 250 },
    ]);
  });

  it("swaps in a different arrow and returns the old stack", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const bronze = await ammunition("arrows", 3);
    const iron = await ammunition("arrows", 6);
    await stock(kingdom.id, bronze.id, 100);
    await stock(kingdom.id, iron.id, 100);

    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      bronze.id,
      80,
    );
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      iron.id,
      30,
    );

    expect(await heldCount(kingdom.id, bronze.id)).toBe(100);
    expect(await heldCount(kingdom.id, iron.id)).toBe(70);
    expect(await loadedIn(owner.kingdomCommanderId)).toEqual([
      { slot: "arrows", itemId: iron.id, quantity: 30 },
    ]);
  });

  it("keeps arrows and bolts in separate slots", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const arrows = await ammunition("arrows", 3);
    const bolts = await ammunition("bolts", 4);
    await stock(kingdom.id, arrows.id, 10);
    await stock(kingdom.id, bolts.id, 10);

    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      10,
    );
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      bolts.id,
      10,
    );

    expect(await loadedIn(owner.kingdomCommanderId)).toHaveLength(2);
  });

  it("unloads the whole stack back to inventory", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const arrows = await ammunition("arrows", 3);
    await stock(kingdom.id, arrows.id, 300);
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      300,
    );

    await equipment.unequip(kingdom.id, owner.kingdomCommanderId, "arrows");

    expect(await heldCount(kingdom.id, arrows.id)).toBe(300);
    expect(await loadedIn(owner.kingdomCommanderId)).toEqual([]);
  });

  it("enforces the slot capacity and the item kinds", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const arrows = await ammunition("arrows", 3);
    const sword = await gearItem("weapon", {}, []);
    await stock(kingdom.id, arrows.id, AMMUNITION_SLOT_CAPACITY + 10);
    await stock(kingdom.id, sword.id);
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      AMMUNITION_SLOT_CAPACITY,
    );

    await expect(
      equipment.loadAmmunition(
        kingdom.id,
        owner.kingdomCommanderId,
        arrows.id,
        1,
      ),
    ).rejects.toThrow("AMMUNITION_SLOT_FULL");
    await expect(
      equipment.loadAmmunition(
        kingdom.id,
        owner.kingdomCommanderId,
        sword.id,
        1,
      ),
    ).rejects.toThrow("ITEM_NOT_AMMUNITION");
    await expect(
      equipment.equip(kingdom.id, owner.kingdomCommanderId, arrows.id),
    ).rejects.toThrow("ITEM_NOT_EQUIPPABLE");
    await expect(
      equipment.loadAmmunition(
        kingdom.id,
        owner.kingdomCommanderId,
        arrows.id,
        0,
      ),
    ).rejects.toThrow("INVALID_QUANTITY");
  });

  it("adds the loaded arrows' stats to the march and shows the count", async () => {
    const kingdom = await createKingdom();
    const owner = await ownedCommander(kingdom.id);
    const arrows = await ammunition("arrows", 6);
    await stock(kingdom.id, arrows.id, 40);
    await equipment.loadAmmunition(
      kingdom.id,
      owner.kingdomCommanderId,
      arrows.id,
      40,
    );

    const kit = await commanderKit(testDb, kingdom.id, {
      commanderId: owner.commanderId,
    });
    const commander = await listed(kingdom.id, owner.kingdomCommanderId);

    expect(marchStatMultiplier(kit, "archerAttack")).toBeCloseTo(1.06);
    expect(commander.equipment).toEqual([
      expect.objectContaining({
        slot: "arrows",
        itemId: arrows.id,
        quantity: 40,
      }),
    ]);
  });
});

describe("gear and march speed", () => {
  async function sendWith(equipEffects: SkillEffect[]) {
    const kingdom = await createKingdom(undefined, farSpot());
    await testDb
      .insert(kingdomTroops)
      .values({ kingdomId: kingdom.id, troopId, count: 100 });
    const owner = await ownedCommander(kingdom.id);
    const boots = await gearItem("boots", {}, equipEffects);
    await stock(kingdom.id, boots.id);
    await equipment.equip(kingdom.id, owner.kingdomCommanderId, boots.id);
    const sent = await marchService.sendMarch({
      kingdomId: kingdom.id,
      endX: kingdom.mapX + 500,
      endY: kingdom.mapY,
      commanderId: owner.commanderId,
      troops: { [troopId]: 40 },
    });
    sentMarchIds.push(sent.marchId);
    const [march] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, sent.marchId));
    return march!;
  }

  it("counts gear speed as the march's permanent speed", async () => {
    const march = await sendWith([statBuff("marchSpeed", linear(8))]);

    expect(march.speedUnitsPerSecond).toBeCloseTo(50 * 1.08);
    expect(march.standingSpeedPercent).toBeCloseTo(8);
  });

  it("never lets penalties stop a march outright", async () => {
    const march = await sendWith([statDebuff("marchSpeed", linear(150))]);

    expect(march.speedUnitsPerSecond).toBeCloseTo(
      50 * MIN_MARCH_SPEED_MULTIPLIER,
    );
    expect(march.standingSpeedPercent).toBeCloseTo(
      (MIN_MARCH_SPEED_MULTIPLIER - 1) * 100,
    );
  });
});
