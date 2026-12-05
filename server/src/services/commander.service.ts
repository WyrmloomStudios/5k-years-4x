import type { DB } from "../db/index.js";
import { isUniqueViolation } from "../db/pg-errors.js";
import {
  commanders,
  commanderSkills,
  commanderTalentTrees,
  items,
  kingdomCommanders,
  kingdomCommanderSkills,
  kingdomCommanderTalents,
  kingdomInventory,
  skills,
  talents,
  talentTrees,
} from "../db/schema.js";
import { and, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import {
  MAX_CUSTOM_SKILL_SLOTS,
  starPieceCost,
  UNLOCK_MEDAL_COST,
  SCALED_ATTRIBUTES,
  talentPointsFor,
  type ScaledAttribute,
} from "../config/commander.config.js";
import {
  effectiveAttributes,
  gearAttributePoints,
  gearOfKingdomCommanders,
  type GearPiece,
} from "./commander-gear.js";
import { standingStatLines } from "./skill-effect.js";
import type { GearAttributes } from "../db/schema.js";

export type UnlockedKingdomCommander = Awaited<
  ReturnType<CommanderService["unlockCommander"]>
>;

const commanderProfileColumns = {
  name: commanders.name,
  title: commanders.title,
  type: commanders.type,
  hexIconKey: commanders.hexIconKey,
  hexLockedKey: commanders.hexLockedKey,
  backgroundIllustrationKey: commanders.backgroundIllustrationKey,
  selectionCardKey: commanders.selectionCardKey,
  specializations: commanders.specializations,
  rarity: commanders.rarity,
  strength: commanders.strength,
  dexterity: commanders.dexterity,
  intelligence: commanders.intelligence,
  siege: commanders.siege,
  leadership: commanders.leadership,
  agility: commanders.agility,
  marchSpeedMultiplier: commanders.marchSpeedMultiplier,
} as const;

function roundAttributes<T extends Partial<Record<ScaledAttribute, number>>>(
  stats: T,
): T {
  const rounded: Record<string, unknown> = { ...stats };

  for (const attribute of SCALED_ATTRIBUTES) {
    const value = rounded[attribute];
    if (typeof value === "number") rounded[attribute] = Math.round(value);
  }

  return rounded as T;
}

const talentColumns = {
  talentId: talents.id,
  name: talents.name,
  iconKey: talents.iconKey,
  descriptionTemplate: talents.descriptionTemplate,
  maxRank: talents.maxRank,
  gridRow: talents.gridRow,
  gridColumn: talents.gridColumn,
  requiresTalentId: talents.requiresTalentId,
  requiresPointsInTree: talents.requiresPointsInTree,
  effects: talents.effects,
  grantsSkillId: talents.grantsSkillId,
} as const;

interface TalentReachabilityRow {
  talentId: string;
  treeId: string;
  maxRank: number;
  requiresTalentId: string | null;
  requiresPointsInTree: number;
}

function isAllocationReachable(
  catalogRows: TalentReachabilityRow[],
  requestedRankByTalentId: Map<string, number>,
): boolean {
  const catalogByTalentId = new Map(
    catalogRows.map((row) => [row.talentId, row]),
  );
  const placedRankByTalentId = new Map<string, number>();
  const placedByTreeId = new Map<string, number>();

  let remaining = 0;
  for (const rank of requestedRankByTalentId.values()) remaining += rank;

  while (remaining > 0) {
    let progressed = false;

    for (const row of catalogRows) {
      const requested = requestedRankByTalentId.get(row.talentId) ?? 0;
      const placed = placedRankByTalentId.get(row.talentId) ?? 0;
      if (placed >= requested) continue;

      if ((placedByTreeId.get(row.treeId) ?? 0) < row.requiresPointsInTree) {
        continue;
      }

      if (row.requiresTalentId) {
        const prerequisite = catalogByTalentId.get(row.requiresTalentId);
        if (!prerequisite) return false;
        const prerequisitePlaced =
          placedRankByTalentId.get(row.requiresTalentId) ?? 0;
        if (prerequisitePlaced < prerequisite.maxRank) continue;
      }

      placedRankByTalentId.set(row.talentId, placed + 1);
      placedByTreeId.set(row.treeId, (placedByTreeId.get(row.treeId) ?? 0) + 1);
      remaining -= 1;
      progressed = true;
    }

    if (!progressed) return false;
  }

  return true;
}

export function equipmentView(piece: GearPiece) {
  return {
    slot: piece.slot,
    itemId: piece.itemId,
    key: piece.key,
    name: piece.name,
    iconKey: piece.iconKey,
    rarity: piece.rarity,
    requiredLevel: piece.requiredLevel,
    quantity: piece.quantity,
    attributes: piece.attributes,
    statLines: standingStatLines(piece.equipEffects),
  };
}

function sumRanks(rows: Array<{ rank: number }>): number {
  return rows.reduce((total, row) => total + row.rank, 0);
}

function starPreview(
  baseStats: Record<ScaledAttribute, number>,
  owned: { level: number; starCount: number },
  gear: GearAttributes,
): Record<ScaledAttribute, { current: number; next: number }> | null {
  if (starPieceCost(owned.starCount) === null) return null;

  const stats = Object.fromEntries(
    SCALED_ATTRIBUTES.map((attribute) => [attribute, baseStats[attribute]]),
  ) as Record<ScaledAttribute, number>;
  const current = roundAttributes(
    effectiveAttributes(stats, owned.level, owned.starCount, gear),
  );
  const next = roundAttributes(
    effectiveAttributes(stats, owned.level, owned.starCount + 1, gear),
  );

  return Object.fromEntries(
    SCALED_ATTRIBUTES.map((attribute) => [
      attribute,
      { current: current[attribute], next: next[attribute] },
    ]),
  ) as Record<ScaledAttribute, { current: number; next: number }>;
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const bucket = map.get(keyOf(item));
    if (bucket) bucket.push(item);
    else map.set(keyOf(item), [item]);
  }
  return map;
}

export class CommanderService {
  constructor(private readonly db: DB) {}

  async getAllCommanders() {
    const rows = await this.db
      .select({
        commanderId: commanders.id,
        marchIconKey: commanders.marchIconKey,
        ...commanderProfileColumns,
      })
      .from(commanders);

    if (rows.length === 0) return [];

    const skillRows = await this.db
      .select({
        commanderId: commanderSkills.commanderId,
        skillId: skills.id,
        name: skills.name,
        type: skills.type,
        iconKey: skills.iconKey,
        descriptionTemplate: skills.descriptionTemplate,
        effects: skills.effects,
        targetType: skills.targetType,
        rageRequirement: skills.rageRequirement,
        slotType: commanderSkills.slotType,
      })
      .from(commanderSkills)
      .innerJoin(skills, eq(commanderSkills.skillId, skills.id))
      .where(
        inArray(
          commanderSkills.commanderId,
          rows.map((r) => r.commanderId),
        ),
      );

    const skillsByCommander = groupBy(skillRows, (s) => s.commanderId);

    return rows.map((r) => ({
      ...r,
      nativeSkills: skillsByCommander.get(r.commanderId) ?? [],
    }));
  }

  async getMedalCosts(kingdomId: string, commanderId: string) {
    const [commander] = await this.db
      .select({
        rarity: commanders.rarity,
        medalItemId: commanders.medalItemId,
        strength: commanders.strength,
        dexterity: commanders.dexterity,
        agility: commanders.agility,
        intelligence: commanders.intelligence,
        siege: commanders.siege,
        leadership: commanders.leadership,
      })
      .from(commanders)
      .where(eq(commanders.id, commanderId))
      .limit(1);
    if (!commander) throw new Error("COMMANDER_NOT_FOUND");

    const [owned] = await this.db
      .select({
        id: kingdomCommanders.id,
        starCount: kingdomCommanders.starCount,
        level: kingdomCommanders.level,
      })
      .from(kingdomCommanders)
      .where(
        and(
          eq(kingdomCommanders.kingdomId, kingdomId),
          eq(kingdomCommanders.commanderId, commanderId),
        ),
      )
      .limit(1);

    const base = {
      commanderId,
      unlocked: Boolean(owned),
      starCount: owned?.starCount ?? 0,
      starPreview: owned
        ? starPreview(
            commander,
            owned,
            gearAttributePoints(
              await gearOfKingdomCommanders(this.db, [owned.id]),
            ),
          )
        : null,
    };

    if (!commander.medalItemId) {
      return { ...base, hasMedal: false, medal: null };
    }

    const [medal] = await this.db
      .select({
        itemId: items.id,
        key: items.key,
        name: items.name,
        iconKey: items.iconKey,
        rarity: items.rarity,
      })
      .from(items)
      .where(eq(items.id, commander.medalItemId))
      .limit(1);

    const [held] = await this.db
      .select({ quantity: kingdomInventory.quantity })
      .from(kingdomInventory)
      .where(
        and(
          eq(kingdomInventory.kingdomId, kingdomId),
          eq(kingdomInventory.itemId, commander.medalItemId),
        ),
      )
      .limit(1);

    return {
      ...base,
      hasMedal: true,
      medal: {
        ...medal!,
        owned: held?.quantity ?? 0,
        unlockCost: UNLOCK_MEDAL_COST[commander.rarity],
        nextStarPieceCost: owned ? starPieceCost(owned.starCount) : null,
      },
    };
  }

  async upgradeStar(kingdomId: string, kingdomCommanderId: string) {
    await this.db.transaction(async (tx) => {
      const [kc] = await tx
        .select({
          starCount: kingdomCommanders.starCount,
          commanderId: kingdomCommanders.commanderId,
        })
        .from(kingdomCommanders)
        .where(
          and(
            eq(kingdomCommanders.id, kingdomCommanderId),
            eq(kingdomCommanders.kingdomId, kingdomId),
          ),
        )
        .for("update")
        .limit(1);
      if (!kc) throw new Error("KINGDOM_COMMANDER_NOT_FOUND");

      const cost = starPieceCost(kc.starCount);
      if (cost === null) throw new Error("MAX_STARS");

      const [commander] = await tx
        .select({ medalItemId: commanders.medalItemId })
        .from(commanders)
        .where(eq(commanders.id, kc.commanderId))
        .limit(1);
      if (!commander?.medalItemId) throw new Error("COMMANDER_NOT_UPGRADABLE");

      const [spent] = await tx
        .update(kingdomInventory)
        .set({
          quantity: sql`${kingdomInventory.quantity} - ${cost}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(kingdomInventory.kingdomId, kingdomId),
            eq(kingdomInventory.itemId, commander.medalItemId),
            gte(kingdomInventory.quantity, cost),
          ),
        )
        .returning({ quantity: kingdomInventory.quantity });
      if (!spent) throw new Error("NOT_ENOUGH_MEDALS");

      await tx
        .update(kingdomCommanders)
        .set({ starCount: kc.starCount + 1 })
        .where(eq(kingdomCommanders.id, kingdomCommanderId));
    });

    const [upgraded] = await this.getKingdomCommanders(kingdomId, [
      kingdomCommanderId,
    ]);
    if (!upgraded) throw new Error("KINGDOM_COMMANDER_NOT_FOUND");
    return upgraded;
  }

  async unlockCommander(
    kingdomId: string,
    commanderId: string,
    { chargeMedals = true }: { chargeMedals?: boolean } = {},
  ) {
    const [commander] = await this.db
      .select({
        marchIconKey: commanders.marchIconKey,
        rarity: commanders.rarity,
        medalItemId: commanders.medalItemId,
      })
      .from(commanders)
      .where(eq(commanders.id, commanderId))
      .limit(1);
    if (!commander) throw new Error("COMMANDER_NOT_FOUND");
    if (chargeMedals && !commander.medalItemId) {
      throw new Error("COMMANDER_NOT_UNLOCKABLE");
    }

    const insertedId = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(kingdomCommanders)
        .values({
          kingdomId,
          commanderId,
          marchIconKey: commander.marchIconKey,
        })
        .onConflictDoNothing({
          target: [kingdomCommanders.kingdomId, kingdomCommanders.commanderId],
        })
        .returning({ id: kingdomCommanders.id });
      if (!row) throw new Error("ALREADY_UNLOCKED");

      if (chargeMedals) {
        const cost = UNLOCK_MEDAL_COST[commander.rarity];
        const [spent] = await tx
          .update(kingdomInventory)
          .set({
            quantity: sql`${kingdomInventory.quantity} - ${cost}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(kingdomInventory.kingdomId, kingdomId),
              eq(kingdomInventory.itemId, commander.medalItemId!),
              gte(kingdomInventory.quantity, cost),
            ),
          )
          .returning({ quantity: kingdomInventory.quantity });
        if (!spent) throw new Error("NOT_ENOUGH_MEDALS");
      }

      const forcedKit = await tx
        .select({
          skillId: commanderSkills.skillId,
          slotType: commanderSkills.slotType,
        })
        .from(commanderSkills)
        .where(eq(commanderSkills.commanderId, commanderId));

      if (forcedKit.length > 0) {
        await tx.insert(kingdomCommanderSkills).values(
          forcedKit.map((s, i) => ({
            kingdomCommanderId: row.id,
            skillId: s.skillId,
            slotType: s.slotType,
            slotNumber: i + 1,
            level: 1,
          })),
        );
      }

      return row.id;
    });

    const [unlocked] = await this.getKingdomCommanders(kingdomId, [insertedId]);
    if (!unlocked) throw new Error("INSERT_FAILED");
    return unlocked;
  }

  async getKingdomCommanders(
    kingdomId: string,
    kingdomCommanderIds?: string[],
  ) {
    const rows = await this.db
      .select({
        id: kingdomCommanders.id,
        kingdomId: kingdomCommanders.kingdomId,
        commanderId: kingdomCommanders.commanderId,
        level: kingdomCommanders.level,
        rank: kingdomCommanders.rank,
        experience: kingdomCommanders.experience,
        marchIconKey: kingdomCommanders.marchIconKey,
        starCount: kingdomCommanders.starCount,
        ...commanderProfileColumns,
      })
      .from(kingdomCommanders)
      .innerJoin(commanders, eq(kingdomCommanders.commanderId, commanders.id))
      .where(
        and(
          eq(kingdomCommanders.kingdomId, kingdomId),
          kingdomCommanderIds
            ? inArray(kingdomCommanders.id, kingdomCommanderIds)
            : undefined,
        ),
      );

    if (rows.length === 0) return [];

    const skillRows = await this.db
      .select({
        id: kingdomCommanderSkills.id,
        kingdomCommanderId: kingdomCommanderSkills.kingdomCommanderId,
        skillId: kingdomCommanderSkills.skillId,
        slotType: kingdomCommanderSkills.slotType,
        slotNumber: kingdomCommanderSkills.slotNumber,
        level: kingdomCommanderSkills.level,
        name: skills.name,
        type: skills.type,
        iconKey: skills.iconKey,
        descriptionTemplate: skills.descriptionTemplate,
        effects: skills.effects,
        targetType: skills.targetType,
        rageRequirement: skills.rageRequirement,
      })
      .from(kingdomCommanderSkills)
      .innerJoin(skills, eq(kingdomCommanderSkills.skillId, skills.id))
      .where(
        inArray(
          kingdomCommanderSkills.kingdomCommanderId,
          rows.map((r) => r.id),
        ),
      );

    const talentRows = await this.db
      .select({
        kingdomCommanderId: kingdomCommanderTalents.kingdomCommanderId,
        rank: kingdomCommanderTalents.rank,
      })
      .from(kingdomCommanderTalents)
      .where(
        inArray(
          kingdomCommanderTalents.kingdomCommanderId,
          rows.map((r) => r.id),
        ),
      );

    const gearRows = await gearOfKingdomCommanders(
      this.db,
      rows.map((r) => r.id),
    );

    const skillsByCommander = groupBy(skillRows, (s) => s.kingdomCommanderId);
    const talentsByCommander = groupBy(
      talentRows,
      (talent) => talent.kingdomCommanderId,
    );
    const gearByCommander = groupBy(
      gearRows,
      (piece) => piece.kingdomCommanderId,
    );

    return rows.map((r) => {
      const skillsForCommander = skillsByCommander.get(r.id) ?? [];
      const worn = gearByCommander.get(r.id) ?? [];
      const gearAttributes = gearAttributePoints(worn);
      return {
        ...r,
        ...roundAttributes(
          effectiveAttributes(r, r.level, r.starCount, gearAttributes),
        ),
        gearAttributes,
        equipment: worn.map(equipmentView),
        nativeSkills: skillsForCommander.filter((s) => s.slotType !== "custom"),
        customSkills: skillsForCommander.filter((s) => s.slotType === "custom"),
        talentPoints: talentPointsFor(r.level, r.starCount),
        spentTalentPoints: sumRanks(talentsByCommander.get(r.id) ?? []),
      };
    });
  }

  async equipCustomSkill(
    kingdomId: string,
    kingdomCommanderId: string,
    skillId: string,
    slotNumber: number,
  ) {
    if (
      !Number.isInteger(slotNumber) ||
      slotNumber < 1 ||
      slotNumber > MAX_CUSTOM_SKILL_SLOTS
    ) {
      throw new Error("INVALID_SLOT");
    }

    const [kc] = await this.db
      .select({ id: kingdomCommanders.id })
      .from(kingdomCommanders)
      .where(
        and(
          eq(kingdomCommanders.id, kingdomCommanderId),
          eq(kingdomCommanders.kingdomId, kingdomId),
        ),
      )
      .limit(1);
    if (!kc) throw new Error("KINGDOM_COMMANDER_NOT_FOUND");

    const [skill] = await this.db
      .select({
        id: skills.id,
        isNativePrimary: skills.isNativePrimary,
        isNativeSecondary: skills.isNativeSecondary,
      })
      .from(skills)
      .where(eq(skills.id, skillId))
      .limit(1);
    if (!skill) throw new Error("SKILL_NOT_FOUND");

    const [kitEntry] = await this.db
      .select({ id: commanderSkills.id })
      .from(commanderSkills)
      .where(eq(commanderSkills.skillId, skillId))
      .limit(1);
    if (skill.isNativePrimary || skill.isNativeSecondary || kitEntry) {
      throw new Error("SKILL_NOT_EQUIPPABLE");
    }

    try {
      return await this.db.transaction(async (tx) => {
        const [elsewhere] = await tx
          .select({ id: kingdomCommanderSkills.id })
          .from(kingdomCommanderSkills)
          .where(
            and(
              eq(kingdomCommanderSkills.kingdomCommanderId, kingdomCommanderId),
              eq(kingdomCommanderSkills.skillId, skillId),
              or(
                ne(kingdomCommanderSkills.slotType, "custom"),
                ne(kingdomCommanderSkills.slotNumber, slotNumber),
              ),
            ),
          )
          .limit(1);
        if (elsewhere) throw new Error("SKILL_ALREADY_EQUIPPED");

        const [row] = await tx
          .insert(kingdomCommanderSkills)
          .values({
            kingdomCommanderId,
            skillId,
            slotType: "custom",
            slotNumber,
            level: 1,
          })
          .onConflictDoUpdate({
            target: [
              kingdomCommanderSkills.kingdomCommanderId,
              kingdomCommanderSkills.slotType,
              kingdomCommanderSkills.slotNumber,
            ],
            set: { skillId, level: 1, customAnimationKey: null },
          })
          .returning();
        if (!row) throw new Error("INSERT_FAILED");
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new Error("SKILL_ALREADY_EQUIPPED");
      throw err;
    }
  }

  private async loadTalentState(
    executor: DB,
    kingdomId: string,
    kingdomCommanderId: string,
    lockOwner = false,
  ) {
    const ownerQuery = executor
      .select({
        commanderId: kingdomCommanders.commanderId,
        level: kingdomCommanders.level,
        starCount: kingdomCommanders.starCount,
      })
      .from(kingdomCommanders)
      .where(
        and(
          eq(kingdomCommanders.id, kingdomCommanderId),
          eq(kingdomCommanders.kingdomId, kingdomId),
        ),
      )
      .limit(1);

    const [owner] = await (lockOwner ? ownerQuery.for("update") : ownerQuery);
    if (!owner) throw new Error("KINGDOM_COMMANDER_NOT_FOUND");

    const catalogRows = await executor
      .select({
        treeId: talentTrees.id,
        treeName: talentTrees.name,
        treeSpecialization: talentTrees.specialization,
        treeIconKey: talentTrees.iconKey,
        displayOrder: commanderTalentTrees.displayOrder,
        ...talentColumns,
      })
      .from(commanderTalentTrees)
      .innerJoin(talentTrees, eq(commanderTalentTrees.treeId, talentTrees.id))
      .innerJoin(talents, eq(talents.treeId, talentTrees.id))
      .where(eq(commanderTalentTrees.commanderId, owner.commanderId))
      .orderBy(
        commanderTalentTrees.displayOrder,
        talents.gridRow,
        talents.gridColumn,
      );

    const investedRows = await executor
      .select({
        talentId: kingdomCommanderTalents.talentId,
        rank: kingdomCommanderTalents.rank,
      })
      .from(kingdomCommanderTalents)
      .where(
        eq(kingdomCommanderTalents.kingdomCommanderId, kingdomCommanderId),
      );

    const rankByTalentId = new Map(
      investedRows.map((row) => [row.talentId, row.rank]),
    );

    return {
      owner,
      catalogRows,
      rankByTalentId,
      talentPoints: talentPointsFor(owner.level, owner.starCount),
      spentPoints: sumRanks(investedRows),
    };
  }

  async getCommanderTalents(kingdomId: string, kingdomCommanderId: string) {
    const { catalogRows, rankByTalentId, talentPoints, spentPoints } =
      await this.loadTalentState(this.db, kingdomId, kingdomCommanderId);

    const grantedSkillIds = catalogRows
      .map((row) => row.grantsSkillId)
      .filter((skillId): skillId is string => skillId !== null);

    const grantedSkills = grantedSkillIds.length
      ? await this.db
          .select({
            skillId: skills.id,
            name: skills.name,
            type: skills.type,
            iconKey: skills.iconKey,
            descriptionTemplate: skills.descriptionTemplate,
            effects: skills.effects,
            targetType: skills.targetType,
            rageRequirement: skills.rageRequirement,
          })
          .from(skills)
          .where(inArray(skills.id, grantedSkillIds))
      : [];

    const grantedSkillById = new Map(
      grantedSkills.map((skill) => [skill.skillId, skill]),
    );

    const treesByTree = groupBy(catalogRows, (row) => row.treeId);

    const trees = [...treesByTree.values()].map((treeRows) => {
      const first = treeRows[0]!;
      return {
        treeId: first.treeId,
        name: first.treeName,
        specialization: first.treeSpecialization,
        iconKey: first.treeIconKey,
        displayOrder: first.displayOrder,
        spentInTree: treeRows.reduce(
          (total, row) => total + (rankByTalentId.get(row.talentId) ?? 0),
          0,
        ),
        talents: treeRows.map((row) => ({
          talentId: row.talentId,
          name: row.name,
          iconKey: row.iconKey,
          descriptionTemplate: row.descriptionTemplate,
          maxRank: row.maxRank,
          gridRow: row.gridRow,
          gridColumn: row.gridColumn,
          requiresTalentId: row.requiresTalentId,
          requiresPointsInTree: row.requiresPointsInTree,
          effects: row.effects,
          rank: rankByTalentId.get(row.talentId) ?? 0,
          grantedSkill: row.grantsSkillId
            ? (grantedSkillById.get(row.grantsSkillId) ?? null)
            : null,
        })),
      };
    });

    return {
      kingdomCommanderId,
      talentPoints,
      spentPoints,
      trees,
    };
  }

  async applyTalentAllocation(
    kingdomId: string,
    kingdomCommanderId: string,
    allocation: Array<{ talentId: string; rank: number }>,
  ) {
    await this.db.transaction(async (tx) => {
      const { catalogRows, talentPoints } = await this.loadTalentState(
        tx as unknown as DB,
        kingdomId,
        kingdomCommanderId,
        true,
      );

      const catalogByTalentId = new Map(
        catalogRows.map((row) => [row.talentId, row]),
      );
      const requestedRankByTalentId = new Map<string, number>();

      for (const entry of allocation) {
        if (requestedRankByTalentId.has(entry.talentId)) {
          throw new Error("DUPLICATE_TALENT");
        }

        const catalogRow = catalogByTalentId.get(entry.talentId);
        if (!catalogRow) throw new Error("TALENT_NOT_AVAILABLE");
        if (entry.rank > catalogRow.maxRank) throw new Error("TALENT_MAXED");

        requestedRankByTalentId.set(entry.talentId, entry.rank);
      }

      for (const [talentId, rank] of [...requestedRankByTalentId]) {
        if (rank === 0) requestedRankByTalentId.delete(talentId);
      }

      let requestedTotal = 0;
      for (const rank of requestedRankByTalentId.values()) {
        requestedTotal += rank;
      }
      if (requestedTotal > talentPoints) throw new Error("NO_TALENT_POINTS");

      if (!isAllocationReachable(catalogRows, requestedRankByTalentId)) {
        throw new Error("PREREQUISITE_NOT_MET");
      }

      await tx
        .delete(kingdomCommanderTalents)
        .where(
          eq(kingdomCommanderTalents.kingdomCommanderId, kingdomCommanderId),
        );

      if (requestedRankByTalentId.size > 0) {
        await tx.insert(kingdomCommanderTalents).values(
          [...requestedRankByTalentId].map(([talentId, rank]) => ({
            kingdomCommanderId,
            talentId,
            rank,
          })),
        );
      }
    });

    return this.getCommanderTalents(kingdomId, kingdomCommanderId);
  }
}
