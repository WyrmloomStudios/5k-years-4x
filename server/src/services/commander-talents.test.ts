import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});

import {
  MAX_TALENT_POINTS,
  TALENT_POINTS_PER_LEVEL,
  TALENT_POINTS_PER_STAR,
  talentPointsFor,
} from "../config/commander.config.js";
import {
  commanders,
  commanderSpecializationEnum,
  commanderTalentTrees,
  kingdomCommanders,
  kingdomCommanderTalents,
  skills,
  talents,
  talentTrees,
} from "../db/schema.js";
import { statBuff, table } from "../db/seeds/skill-effect.builders.js";
import { createKingdom, testDb } from "../test/db.js";
import { CommanderService } from "./commander.service.js";
import { commanderKit, resolveStatPercent } from "./skill-effect.js";

const service = new CommanderService(testDb);

let fixtureSeq = 0;

interface TalentFixture {
  kingdomId: string;
  commanderId: string;
  kingdomCommanderId: string;
  treeId: string;
  rootTalentId: string;
  gatedTalentId: string;
  tierTalentId: string;
  grantTalentId: string;
  grantedSkillId: string;
}

async function createTalentFixture(
  options: { level?: number; starCount?: number } = {},
): Promise<TalentFixture> {
  const suffix = ++fixtureSeq;
  const kingdom = await createKingdom();

  const [commander] = await testDb
    .insert(commanders)
    .values({
      name: `Talent Tester ${suffix}`,
      title: "Of The Grid",
      type: ["infantry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      strength: 10,
      dexterity: 10,
      intelligence: 10,
      siege: 10,
      leadership: 10,
      agility: 10,
      specializations: ["infantry"],
      rarity: "epic",
    })
    .returning();

  const [kingdomCommander] = await testDb
    .insert(kingdomCommanders)
    .values({
      kingdomId: kingdom.id,
      commanderId: commander!.id,
      marchIconKey: "x",
      level: options.level ?? 10,
      starCount: options.starCount ?? 0,
    })
    .returning();

  const [tree] = await testDb
    .insert(talentTrees)
    .values({
      name: `Grid ${suffix}`,
      specialization:
        commanderSpecializationEnum.enumValues[
          suffix % commanderSpecializationEnum.enumValues.length
        ]!,
      iconKey: "x",
    })
    .returning();

  await testDb.insert(commanderTalentTrees).values({
    commanderId: commander!.id,
    treeId: tree!.id,
    displayOrder: 0,
  });

  const [rootTalent] = await testDb
    .insert(talents)
    .values({
      treeId: tree!.id,
      name: "Root",
      iconKey: "x",
      descriptionTemplate: "+{{stat_buff.infantryAttack}}%",
      maxRank: 2,
      gridRow: 0,
      gridColumn: 0,
      effects: [statBuff("infantryAttack", table(5, 10))],
    })
    .returning();

  const [gatedTalent] = await testDb
    .insert(talents)
    .values({
      treeId: tree!.id,
      name: "Gated",
      iconKey: "x",
      descriptionTemplate: "+{{stat_buff.cavalryAttack}}%",
      maxRank: 2,
      gridRow: 1,
      gridColumn: 0,
      requiresTalentId: rootTalent!.id,
      requiresPointsInTree: 2,
      effects: [statBuff("cavalryAttack", table(7, 14))],
    })
    .returning();

  const [grantedSkill] = await testDb
    .insert(skills)
    .values({
      name: `Granted Blow ${suffix}`,
      type: "passive",
      iconKey: "x",
      descriptionTemplate: "+{{stat_buff.attack}}%",
      targetType: "self",
      effects: [statBuff("attack", table(3, 6))],
    })
    .returning();

  const [tierTalent] = await testDb
    .insert(talents)
    .values({
      treeId: tree!.id,
      name: "Tier",
      iconKey: "x",
      descriptionTemplate: "+{{stat_buff.archerAttack}}%",
      maxRank: 1,
      gridRow: 3,
      gridColumn: 0,
      requiresPointsInTree: 3,
      effects: [statBuff("archerAttack", table(9))],
    })
    .returning();

  const [grantTalent] = await testDb
    .insert(talents)
    .values({
      treeId: tree!.id,
      name: "Grant",
      iconKey: "x",
      descriptionTemplate: "Unlocks a skill.",
      maxRank: 2,
      gridRow: 2,
      gridColumn: 0,
      effects: [],
      grantsSkillId: grantedSkill!.id,
    })
    .returning();

  return {
    kingdomId: kingdom.id,
    commanderId: commander!.id,
    kingdomCommanderId: kingdomCommander!.id,
    treeId: tree!.id,
    rootTalentId: rootTalent!.id,
    gatedTalentId: gatedTalent!.id,
    tierTalentId: tierTalent!.id,
    grantTalentId: grantTalent!.id,
    grantedSkillId: grantedSkill!.id,
  };
}

beforeEach(async () => {
  await testDb.delete(kingdomCommanderTalents);
  await testDb.delete(commanderTalentTrees);
  await testDb.delete(talents);
  await testDb.delete(talentTrees);
  await testDb.delete(kingdomCommanders);
  await testDb.delete(commanders);
  await testDb.delete(skills);
});

describe("talentPointsFor", () => {
  it("pays a point per level after the first", () => {
    expect(talentPointsFor(1, 0)).toBe(0);
    expect(talentPointsFor(10, 0)).toBe(9 * TALENT_POINTS_PER_LEVEL);
  });

  it("pays a bonus per completed star, ignoring partial pieces", () => {
    expect(talentPointsFor(1, 2)).toBe(0);
    expect(talentPointsFor(1, 3)).toBe(TALENT_POINTS_PER_STAR);
    expect(talentPointsFor(1, 5)).toBe(TALENT_POINTS_PER_STAR);
    expect(talentPointsFor(1, 6)).toBe(2 * TALENT_POINTS_PER_STAR);
  });

  it("clamps past the level and star ceilings", () => {
    expect(talentPointsFor(9999, 9999)).toBe(MAX_TALENT_POINTS);
  });
});

describe("getCommanderTalents", () => {
  it("returns the commander's trees with the player's ranks and point budget", async () => {
    const fixture = await createTalentFixture({ level: 6, starCount: 3 });

    const before = await service.getCommanderTalents(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
    );

    expect(before.talentPoints).toBe(talentPointsFor(6, 3));
    expect(before.spentPoints).toBe(0);
    expect(before.trees).toHaveLength(1);
    expect(before.trees[0]!.talents).toHaveLength(4);
    expect(before.trees[0]!.talents.every((talent) => talent.rank === 0)).toBe(
      true,
    );

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 1 }],
    );

    const after = await service.getCommanderTalents(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
    );
    expect(after.spentPoints).toBe(1);
    expect(after.trees[0]!.spentInTree).toBe(1);
    expect(
      after.trees[0]!.talents.find(
        (talent) => talent.talentId === fixture.rootTalentId,
      )!.rank,
    ).toBe(1);
  });

  it("carries the granted skill so the UI can show what a node unlocks", async () => {
    const fixture = await createTalentFixture();

    const state = await service.getCommanderTalents(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
    );

    const grantNode = state.trees[0]!.talents.find(
      (talent) => talent.talentId === fixture.grantTalentId,
    )!;
    expect(grantNode.grantedSkill?.skillId).toBe(fixture.grantedSkillId);

    const plainNode = state.trees[0]!.talents.find(
      (talent) => talent.talentId === fixture.rootTalentId,
    )!;
    expect(plainNode.grantedSkill).toBeNull();
  });

  it("rejects a commander another kingdom owns", async () => {
    const fixture = await createTalentFixture();
    const intruder = await createKingdom();

    await expect(
      service.getCommanderTalents(intruder.id, fixture.kingdomCommanderId),
    ).rejects.toThrow("KINGDOM_COMMANDER_NOT_FOUND");
  });
});

describe("applyTalentAllocation", () => {
  it("persists the whole allocation in one call", async () => {
    const fixture = await createTalentFixture();

    const applied = await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [
        { talentId: fixture.rootTalentId, rank: 2 },
        { talentId: fixture.grantTalentId, rank: 1 },
      ],
    );

    expect(applied.spentPoints).toBe(3);
    expect(applied.trees[0]!.spentInTree).toBe(3);
    expect(
      applied.trees[0]!.talents.find(
        (talent) => talent.talentId === fixture.rootTalentId,
      )!.rank,
    ).toBe(2);
  });

  it("replaces the previous allocation rather than adding to it", async () => {
    const fixture = await createTalentFixture();

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 2 }],
    );

    const applied = await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.grantTalentId, rank: 1 }],
    );

    expect(applied.spentPoints).toBe(1);
    expect(
      applied.trees[0]!.talents.find(
        (talent) => talent.talentId === fixture.rootTalentId,
      )!.rank,
    ).toBe(0);
  });

  it("refunds every point when the allocation is empty", async () => {
    const fixture = await createTalentFixture();

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 2 }],
    );

    const cleared = await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [],
    );
    expect(cleared.spentPoints).toBe(0);

    const rows = await testDb
      .select()
      .from(kingdomCommanderTalents)
      .where(
        eq(
          kingdomCommanderTalents.kingdomCommanderId,
          fixture.kingdomCommanderId,
        ),
      );
    expect(rows).toHaveLength(0);
  });

  it("rejects a rank above the talent's maxRank", async () => {
    const fixture = await createTalentFixture();

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [{ talentId: fixture.rootTalentId, rank: 3 }],
      ),
    ).rejects.toThrow("TALENT_MAXED");
  });

  it("holds a gated node shut until its prerequisite is maxed", async () => {
    const fixture = await createTalentFixture();

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [{ talentId: fixture.gatedTalentId, rank: 1 }],
      ),
    ).rejects.toThrow("PREREQUISITE_NOT_MET");

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [
          { talentId: fixture.rootTalentId, rank: 1 },
          { talentId: fixture.gatedTalentId, rank: 1 },
        ],
      ),
    ).rejects.toThrow("PREREQUISITE_NOT_MET");

    const applied = await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [
        { talentId: fixture.rootTalentId, rank: 2 },
        { talentId: fixture.gatedTalentId, rank: 1 },
      ],
    );
    expect(applied.spentPoints).toBe(3);
  });

  it("counts only the points spent before a tier gate, not the gated node itself", async () => {
    const fixture = await createTalentFixture();

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [
          { talentId: fixture.rootTalentId, rank: 2 },
          { talentId: fixture.tierTalentId, rank: 1 },
        ],
      ),
    ).rejects.toThrow("PREREQUISITE_NOT_MET");

    const applied = await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [
        { talentId: fixture.rootTalentId, rank: 2 },
        { talentId: fixture.grantTalentId, rank: 1 },
        { talentId: fixture.tierTalentId, rank: 1 },
      ],
    );
    expect(applied.spentPoints).toBe(4);
  });

  it("refuses to spend more points than the commander has earned", async () => {
    const fixture = await createTalentFixture({ level: 2, starCount: 0 });

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [{ talentId: fixture.rootTalentId, rank: 2 }],
      ),
    ).rejects.toThrow("NO_TALENT_POINTS");
  });

  it("refuses a talent from a tree this commander does not carry", async () => {
    const fixture = await createTalentFixture();
    const other = await createTalentFixture();

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [{ talentId: other.rootTalentId, rank: 1 }],
      ),
    ).rejects.toThrow("TALENT_NOT_AVAILABLE");
  });

  it("refuses an allocation that names the same talent twice", async () => {
    const fixture = await createTalentFixture();

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [
          { talentId: fixture.rootTalentId, rank: 1 },
          { talentId: fixture.rootTalentId, rank: 1 },
        ],
      ),
    ).rejects.toThrow("DUPLICATE_TALENT");
  });

  it("leaves the saved allocation untouched when validation fails", async () => {
    const fixture = await createTalentFixture();

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 2 }],
    );

    await expect(
      service.applyTalentAllocation(
        fixture.kingdomId,
        fixture.kingdomCommanderId,
        [
          { talentId: fixture.grantTalentId, rank: 1 },
          { talentId: fixture.gatedTalentId, rank: 1 },
        ],
      ),
    ).rejects.toThrow("PREREQUISITE_NOT_MET");

    const state = await service.getCommanderTalents(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
    );
    expect(state.spentPoints).toBe(2);
  });

  it("rejects a commander another kingdom owns", async () => {
    const fixture = await createTalentFixture();
    const intruder = await createKingdom();

    await expect(
      service.applyTalentAllocation(intruder.id, fixture.kingdomCommanderId, [
        { talentId: fixture.rootTalentId, rank: 1 },
      ]),
    ).rejects.toThrow("KINGDOM_COMMANDER_NOT_FOUND");
  });
});

describe("commanderKit", () => {
  it("reads an invested talent at its rank, like a passive skill at its level", async () => {
    const fixture = await createTalentFixture();

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 1 }],
    );

    const rankOne = await commanderKit(testDb, fixture.kingdomId, {
      commanderId: fixture.commanderId,
    });
    expect(resolveStatPercent(rankOne, "infantryAttack")).toBe(5);

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.rootTalentId, rank: 2 }],
    );

    const rankTwo = await commanderKit(testDb, fixture.kingdomId, {
      commanderId: fixture.commanderId,
    });
    expect(resolveStatPercent(rankTwo, "infantryAttack")).toBe(10);
  });

  it("adds a granted skill to the kit at the talent's rank", async () => {
    const fixture = await createTalentFixture();

    await service.applyTalentAllocation(
      fixture.kingdomId,
      fixture.kingdomCommanderId,
      [{ talentId: fixture.grantTalentId, rank: 1 }],
    );

    const kit = await commanderKit(testDb, fixture.kingdomId, {
      commanderId: fixture.commanderId,
    });

    const granted = kit.find(
      (entry) => entry.skillId === fixture.grantedSkillId,
    );
    expect(granted?.level).toBe(1);
    expect(resolveStatPercent(kit, "attack")).toBe(3);
  });

  it("leaves the kit empty when nothing is invested", async () => {
    const fixture = await createTalentFixture();

    const kit = await commanderKit(testDb, fixture.kingdomId, {
      commanderId: fixture.commanderId,
    });
    expect(kit).toHaveLength(0);
  });
});
