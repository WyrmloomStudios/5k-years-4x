import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_CUSTOM_SKILL_SLOTS,
  MAX_STAR_COUNT,
  starPieceCost,
  STAT_BONUS_PER_STAR_PIECE,
  UNLOCK_MEDAL_COST,
} from "../config/commander.config.js";
import {
  commanders,
  commanderSkills,
  kingdomCommanders,
  kingdomCommanderSkills,
  kingdomInventory,
  skills,
} from "../db/schema.js";
import { createItem, createKingdom, testDb } from "../test/db.js";
import { CommanderService } from "./commander.service.js";

const service = new CommanderService(testDb as any);
let fixtureSeq = 0;

function nextSeq() {
  return `${++fixtureSeq}_${Date.now()}`;
}

const COST = UNLOCK_MEDAL_COST.rare;

async function createCatalogCommander({
  withMedal = true,
}: { withMedal?: boolean } = {}): Promise<{
  commanderId: string;
  medalItemId: string | null;
}> {
  const medalItemId = withMedal
    ? (await createItem({ type: "medal", effect: null })).id
    : null;
  const [row] = await testDb
    .insert(commanders)
    .values({
      name: `Commander Test ${nextSeq()}`,
      type: ["infantry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: ["dps"],
      strength: 10,
      dexterity: 10,
      agility: 10,
      intelligence: 10,
      siege: 10,
      leadership: 10,
      rarity: "rare",
      medalItemId: medalItemId,
    })
    .returning({ id: commanders.id });
  return { commanderId: row!.id, medalItemId };
}

async function grantMedals(
  kingdomId: string,
  itemId: string,
  quantity: number,
) {
  await testDb.insert(kingdomInventory).values({ kingdomId, itemId, quantity });
}

async function medalCount(kingdomId: string, itemId: string) {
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

async function fundedCommander(kingdomId: string, extra = 0) {
  const fixture = await createCatalogCommander();
  await grantMedals(kingdomId, fixture.medalItemId!, COST + extra);
  return fixture;
}

async function createSkill(
  overrides: Partial<typeof skills.$inferInsert> = {},
): Promise<string> {
  const [row] = await testDb
    .insert(skills)
    .values({
      name: `Skill ${nextSeq()}`.slice(0, 64),
      type: "passive",
      iconKey: "x",
      descriptionTemplate: "x",
      effects: [],
      ...overrides,
    })
    .returning({ id: skills.id });
  return row!.id;
}

async function skillRows(kingdomCommanderId: string) {
  return testDb
    .select({
      skillId: kingdomCommanderSkills.skillId,
      slotNumber: kingdomCommanderSkills.slotNumber,
    })
    .from(kingdomCommanderSkills)
    .where(eq(kingdomCommanderSkills.kingdomCommanderId, kingdomCommanderId));
}

describe("CommanderService.unlockCommander", () => {
  it("spends the medals and returns the full commander", async () => {
    const kingdom = await createKingdom();
    const { commanderId, medalItemId } = await fundedCommander(kingdom.id, 5);
    const kitSkillId = await createSkill({ isNativePrimary: true });
    await testDb
      .insert(commanderSkills)
      .values({ commanderId, skillId: kitSkillId, slotType: "native" });

    const unlocked = await service.unlockCommander(kingdom.id, commanderId);

    expect(await medalCount(kingdom.id, medalItemId!)).toBe(5);
    expect(unlocked.commanderId).toBe(commanderId);
    expect(unlocked.nativeSkills.map((s) => s.skillId)).toEqual([kitSkillId]);
    expect(unlocked.customSkills).toEqual([]);
  });

  it("rejects an unlock without enough medals and keeps them", async () => {
    const kingdom = await createKingdom();
    const { commanderId, medalItemId } = await createCatalogCommander();
    await grantMedals(kingdom.id, medalItemId!, COST - 1);

    await expect(
      service.unlockCommander(kingdom.id, commanderId),
    ).rejects.toThrow("NOT_ENOUGH_MEDALS");

    expect(await medalCount(kingdom.id, medalItemId!)).toBe(COST - 1);
    const owned = await testDb
      .select({ id: kingdomCommanders.id })
      .from(kingdomCommanders)
      .where(eq(kingdomCommanders.kingdomId, kingdom.id));
    expect(owned).toEqual([]);
  });

  it("rejects an unlock with no medals at all", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander();

    await expect(
      service.unlockCommander(kingdom.id, commanderId),
    ).rejects.toThrow("NOT_ENOUGH_MEDALS");
  });

  it("rejects a commander with no unlock medal", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander({ withMedal: false });

    await expect(
      service.unlockCommander(kingdom.id, commanderId),
    ).rejects.toThrow("COMMANDER_NOT_UNLOCKABLE");
  });

  it("unlocks for free when chargeMedals is off (dev route)", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander({ withMedal: false });

    const unlocked = await service.unlockCommander(kingdom.id, commanderId, {
      chargeMedals: false,
    });
    expect(unlocked.commanderId).toBe(commanderId);
  });

  it("rejects a second unlock without charging for it", async () => {
    const kingdom = await createKingdom();
    const { commanderId, medalItemId } = await fundedCommander(
      kingdom.id,
      COST,
    );

    await service.unlockCommander(kingdom.id, commanderId);
    await expect(
      service.unlockCommander(kingdom.id, commanderId),
    ).rejects.toThrow("ALREADY_UNLOCKED");

    expect(await medalCount(kingdom.id, medalItemId!)).toBe(COST);
  });

  it("charges once when two unlocks race", async () => {
    const kingdom = await createKingdom();
    const { commanderId, medalItemId } = await fundedCommander(
      kingdom.id,
      COST,
    );
    const kitSkillId = await createSkill({ isNativePrimary: true });
    await testDb
      .insert(commanderSkills)
      .values({ commanderId, skillId: kitSkillId, slotType: "native" });

    const results = await Promise.allSettled([
      service.unlockCommander(kingdom.id, commanderId),
      service.unlockCommander(kingdom.id, commanderId),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason.message).toBe(
      "ALREADY_UNLOCKED",
    );
    expect(await medalCount(kingdom.id, medalItemId!)).toBe(COST);

    const owned = await testDb
      .select({ id: kingdomCommanders.id })
      .from(kingdomCommanders)
      .where(eq(kingdomCommanders.kingdomId, kingdom.id));
    expect(owned).toHaveLength(1);
    expect(await skillRows(owned[0]!.id)).toHaveLength(1);
  });
});

describe("CommanderService.getMedalCosts", () => {
  it("reports the unlock cost and the medals held", async () => {
    const kingdom = await createKingdom();
    const { commanderId, medalItemId } = await createCatalogCommander();
    await grantMedals(kingdom.id, medalItemId!, 7);

    const costs = await service.getMedalCosts(kingdom.id, commanderId);

    expect(costs).toMatchObject({
      commanderId,
      unlocked: false,
      starCount: 0,
      hasMedal: true,
      medal: {
        itemId: medalItemId,
        owned: 7,
        unlockCost: COST,
        nextStarPieceCost: null,
      },
    });
  });

  it("reports the next star piece once owned", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander();
    expect(
      (await service.getMedalCosts(kingdom.id, commanderId)).medal?.owned,
    ).toBe(0);

    await service.unlockCommander(kingdom.id, commanderId, {
      chargeMedals: false,
    });
    const costs = await service.getMedalCosts(kingdom.id, commanderId);
    expect(costs.unlocked).toBe(true);
    expect(costs.medal?.nextStarPieceCost).toBe(starPieceCost(0));
  });

  it("marks a commander with no medal", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander({ withMedal: false });

    expect(await service.getMedalCosts(kingdom.id, commanderId)).toMatchObject({
      hasMedal: false,
      medal: null,
    });
  });
});

describe("CommanderService star preview", () => {
  it("shows each stat now and after the next piece", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander();
    await service.unlockCommander(kingdom.id, commanderId, {
      chargeMedals: false,
    });

    const { starPreview } = await service.getMedalCosts(
      kingdom.id,
      commanderId,
    );

    expect(starPreview?.strength).toEqual({
      current: 10,
      next: 10 + STAT_BONUS_PER_STAR_PIECE,
    });
    expect(starPreview?.leadership).toEqual({
      current: 10,
      next: 10 + STAT_BONUS_PER_STAR_PIECE,
    });
  });

  it("is null before unlock and once maxed", async () => {
    const kingdom = await createKingdom();
    const { commanderId } = await createCatalogCommander();
    expect(
      (await service.getMedalCosts(kingdom.id, commanderId)).starPreview,
    ).toBeNull();

    const unlocked = await service.unlockCommander(kingdom.id, commanderId, {
      chargeMedals: false,
    });
    await testDb
      .update(kingdomCommanders)
      .set({ starCount: MAX_STAR_COUNT })
      .where(eq(kingdomCommanders.id, unlocked.id));

    expect(
      (await service.getMedalCosts(kingdom.id, commanderId)).starPreview,
    ).toBeNull();
  });
});

describe("CommanderService.upgradeStar", () => {
  let kingdomId: string;
  let kingdomCommanderId: string;
  let medalItemId: string;

  beforeEach(async () => {
    const kingdom = await createKingdom();
    kingdomId = kingdom.id;
    const fixture = await createCatalogCommander();
    medalItemId = fixture.medalItemId!;
    const unlocked = await service.unlockCommander(
      kingdomId,
      fixture.commanderId,
      { chargeMedals: false },
    );
    kingdomCommanderId = unlocked.id;
  });

  async function setStars(starCount: number) {
    await testDb
      .update(kingdomCommanders)
      .set({ starCount })
      .where(eq(kingdomCommanders.id, kingdomCommanderId));
  }

  it("spends the piece's price, adds a piece and boosts stats", async () => {
    await grantMedals(kingdomId, medalItemId, starPieceCost(0)! + 1);

    const upgraded = await service.upgradeStar(kingdomId, kingdomCommanderId);

    expect(upgraded.starCount).toBe(1);
    expect(await medalCount(kingdomId, medalItemId)).toBe(1);
    expect(upgraded.strength).toBe(10 + STAT_BONUS_PER_STAR_PIECE);
    expect(upgraded.siege).toBe(10 + STAT_BONUS_PER_STAR_PIECE);
  });

  it("charges the doubled price for later pieces", async () => {
    await setStars(4);
    await grantMedals(kingdomId, medalItemId, starPieceCost(4)!);

    const upgraded = await service.upgradeStar(kingdomId, kingdomCommanderId);

    expect(upgraded.starCount).toBe(5);
    expect(await medalCount(kingdomId, medalItemId)).toBe(0);
  });

  it("rejects a shortfall without touching stars or medals", async () => {
    await grantMedals(kingdomId, medalItemId, starPieceCost(0)! - 1);

    await expect(
      service.upgradeStar(kingdomId, kingdomCommanderId),
    ).rejects.toThrow("NOT_ENOUGH_MEDALS");

    expect(await medalCount(kingdomId, medalItemId)).toBe(
      starPieceCost(0)! - 1,
    );
    const [kc] = await testDb
      .select({ starCount: kingdomCommanders.starCount })
      .from(kingdomCommanders)
      .where(eq(kingdomCommanders.id, kingdomCommanderId));
    expect(kc!.starCount).toBe(0);
  });

  it("rejects a maxed commander", async () => {
    await setStars(MAX_STAR_COUNT);
    await grantMedals(kingdomId, medalItemId, 99999);

    await expect(
      service.upgradeStar(kingdomId, kingdomCommanderId),
    ).rejects.toThrow("MAX_STARS");
    expect(await medalCount(kingdomId, medalItemId)).toBe(99999);
  });

  it("rejects another kingdom's commander", async () => {
    const other = await createKingdom();
    await expect(
      service.upgradeStar(other.id, kingdomCommanderId),
    ).rejects.toThrow("KINGDOM_COMMANDER_NOT_FOUND");
  });

  it("rejects a commander with no medal", async () => {
    const { commanderId } = await createCatalogCommander({ withMedal: false });
    const unlocked = await service.unlockCommander(kingdomId, commanderId, {
      chargeMedals: false,
    });

    await expect(service.upgradeStar(kingdomId, unlocked.id)).rejects.toThrow(
      "COMMANDER_NOT_UPGRADABLE",
    );
  });

  it("waits for a concurrent upgrade and charges the next piece's price", async () => {
    await grantMedals(kingdomId, medalItemId, starPieceCost(1)!);

    let pending!: Promise<unknown>;
    await testDb.transaction(async (tx) => {
      await tx
        .select({ id: kingdomCommanders.id })
        .from(kingdomCommanders)
        .where(eq(kingdomCommanders.id, kingdomCommanderId))
        .for("update");

      pending = service.upgradeStar(kingdomId, kingdomCommanderId);
      await new Promise((resolve) => setTimeout(resolve, 200));

      await tx
        .update(kingdomCommanders)
        .set({ starCount: 1 })
        .where(eq(kingdomCommanders.id, kingdomCommanderId));
    });
    await pending;

    expect(await medalCount(kingdomId, medalItemId)).toBe(0);
    const [kc] = await testDb
      .select({ starCount: kingdomCommanders.starCount })
      .from(kingdomCommanders)
      .where(eq(kingdomCommanders.id, kingdomCommanderId));
    expect(kc!.starCount).toBe(2);
  });
});

describe("CommanderService.equipCustomSkill", () => {
  let kingdomId: string;
  let kingdomCommanderId: string;

  beforeEach(async () => {
    const kingdom = await createKingdom();
    kingdomId = kingdom.id;
    const { commanderId } = await fundedCommander(kingdomId);
    const unlocked = await service.unlockCommander(kingdomId, commanderId);
    kingdomCommanderId = unlocked.id;
  });

  it("equips a skill into a custom slot", async () => {
    const skillId = await createSkill();

    const row = await service.equipCustomSkill(
      kingdomId,
      kingdomCommanderId,
      skillId,
      1,
    );

    expect(row).toMatchObject({ skillId, slotType: "custom", slotNumber: 1 });
  });

  it.each([0, MAX_CUSTOM_SKILL_SLOTS + 1, 1.5])(
    "rejects slot %s",
    async (slotNumber) => {
      const skillId = await createSkill();
      await expect(
        service.equipCustomSkill(
          kingdomId,
          kingdomCommanderId,
          skillId,
          slotNumber,
        ),
      ).rejects.toThrow("INVALID_SLOT");
    },
  );

  it("rejects another kingdom's commander", async () => {
    const other = await createKingdom();
    const skillId = await createSkill();
    await expect(
      service.equipCustomSkill(other.id, kingdomCommanderId, skillId, 1),
    ).rejects.toThrow("KINGDOM_COMMANDER_NOT_FOUND");
  });

  it.each([{ isNativePrimary: true }, { isNativeSecondary: true }])(
    "rejects a native skill (%o)",
    async (flags) => {
      const skillId = await createSkill(flags);
      await expect(
        service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1),
      ).rejects.toThrow("SKILL_NOT_EQUIPPABLE");
    },
  );

  it("rejects a skill from another commander's forced kit", async () => {
    const { commanderId: otherCommanderId } = await createCatalogCommander();
    const skillId = await createSkill();
    await testDb.insert(commanderSkills).values({
      commanderId: otherCommanderId,
      skillId,
      slotType: "secondary",
    });

    await expect(
      service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1),
    ).rejects.toThrow("SKILL_NOT_EQUIPPABLE");
  });

  it("rejects the same skill in a second slot", async () => {
    const skillId = await createSkill();
    await service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1);

    await expect(
      service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 2),
    ).rejects.toThrow("SKILL_ALREADY_EQUIPPED");
  });

  it("re-equipping the same skill into its own slot is a no-op", async () => {
    const skillId = await createSkill();
    await service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1);
    await service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1);

    expect(await skillRows(kingdomCommanderId)).toEqual([
      { skillId, slotNumber: 1 },
    ]);
  });

  it("replaces whatever was in the slot", async () => {
    const first = await createSkill();
    const second = await createSkill();
    await service.equipCustomSkill(kingdomId, kingdomCommanderId, first, 1);
    await service.equipCustomSkill(kingdomId, kingdomCommanderId, second, 1);

    expect(await skillRows(kingdomCommanderId)).toEqual([
      { skillId: second, slotNumber: 1 },
    ]);
  });

  it("leaves one skill in a slot after concurrent equips", async () => {
    const a = await createSkill();
    const b = await createSkill();

    await Promise.all([
      service.equipCustomSkill(kingdomId, kingdomCommanderId, a, 1),
      service.equipCustomSkill(kingdomId, kingdomCommanderId, b, 1),
    ]);

    const rows = await skillRows(kingdomCommanderId);
    expect(rows).toHaveLength(1);
    expect([a, b]).toContain(rows[0]!.skillId);
  });

  it("lets only one of two concurrent equips of a skill into different slots through", async () => {
    const skillId = await createSkill();

    const results = await Promise.allSettled([
      service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 1),
      service.equipCustomSkill(kingdomId, kingdomCommanderId, skillId, 2),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await skillRows(kingdomCommanderId)).toHaveLength(1);
  });
});
