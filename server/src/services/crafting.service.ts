import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "../db/index.js";
import {
  craftingJobs,
  items,
  kingdomInventory,
  kingdoms,
} from "../db/schema.js";
import {
  MAX_CRAFT_TIMES,
  RECIPES,
  isLineIngredient,
  recipeByKey,
  type Recipe,
  type RecipeCategory,
  type RecipeIngredient,
} from "../config/crafting.config.js";
import {
  GRADED_LINES,
  GRADE_LABEL,
  GRADE_RARITY,
  gradedItemKey,
  gradesAtLeast,
  lowestGrade,
} from "../config/material.config.js";
import {
  requirementViews,
  type RequirementView,
} from "../config/production.config.js";
import {
  MATERIAL_GRADES,
  type MaterialGrade,
} from "../config/resource-node.config.js";
import { isUniqueViolation } from "../db/pg-errors.js";
import { roomRegistry } from "../registry/room.registry.js";
import {
  cancelCraftingCompletion,
  scheduleCraftingCompletion,
} from "../schedulers/crafting.scheduler.js";
import { kingdomBuildingLevels } from "./building-levels.js";
import { ItemService } from "./item.service.js";

const COMPLETE_EARLY_TOLERANCE_MS = 500;

interface ItemSummary {
  itemId: string;
  key: string;
  name: string;
  iconKey: string;
  rarity: string;
}

export interface RecipeInputView extends ItemSummary {
  quantity: number;
  held: number;
  minGrade: MaterialGrade | null;
  gradeLabel: string;
}

export interface RecipeView {
  key: string;
  category: RecipeCategory;
  seconds: number;
  requirements: RequirementView[];
  unlocked: boolean;
  output: ItemSummary & { quantity: number; graded: boolean };
  inputs: RecipeInputView[];
  craftable: number;
}

export interface CraftingJobView {
  id: string;
  recipeKey: string;
  times: number;
  output: ItemSummary & { quantity: number };
  startedAt: string;
  finishesAt: string;
}

export interface CraftingCompleted {
  jobId: string;
  recipeKey: string;
  itemId: string;
  name: string;
  iconKey: string;
  rarity: string;
  quantity: number;
}

type CraftingJobRow = typeof craftingJobs.$inferSelect;
type ConsumedStack = { itemId: string; quantity: number };

export class CraftingService {
  private readonly items: ItemService;

  constructor(private readonly db: DB) {
    this.items = new ItemService(db);
  }

  async listRecipes(kingdomId: string): Promise<RecipeView[]> {
    const keys = [...new Set(RECIPES.flatMap(recipeItemKeys))];
    const [summaries, levels] = await Promise.all([
      this.summariesByKey(keys),
      kingdomBuildingLevels(this.db, kingdomId),
    ]);
    const held = await this.heldByItemId(
      kingdomId,
      [...summaries.values()].map((summary) => summary.itemId),
    );

    const views: RecipeView[] = [];
    for (const recipe of RECIPES) {
      const output = outputSummary(recipe, summaries);
      const inputs = recipe.inputs.map((ingredient) =>
        inputView(ingredient, summaries, held),
      );
      if (!output || inputs.some((input) => input === null)) continue;
      const resolved = inputs.filter(
        (input): input is RecipeInputView => input !== null,
      );
      const requirements = requirementViews(levels, recipe.requires);
      views.push({
        key: recipe.key,
        category: recipe.category,
        seconds: recipe.seconds,
        requirements,
        unlocked: requirements.every((requirement) => requirement.met),
        output,
        inputs: resolved,
        craftable: Math.min(
          MAX_CRAFT_TIMES,
          ...resolved.map((input) => Math.floor(input.held / input.quantity)),
        ),
      });
    }
    return views;
  }

  async activeJob(kingdomId: string): Promise<CraftingJobView | null> {
    const [job] = await this.db
      .select()
      .from(craftingJobs)
      .where(eq(craftingJobs.kingdomId, kingdomId));
    return job ? this.jobView(job) : null;
  }

  async craft(
    kingdomId: string,
    recipeKey: string,
    times: number,
  ): Promise<CraftingJobView> {
    if (!Number.isInteger(times) || times < 1 || times > MAX_CRAFT_TIMES)
      throw new Error("INVALID_TIMES");
    const recipe = recipeByKey(recipeKey);
    if (!recipe) throw new Error("RECIPE_NOT_FOUND");

    const levels = await kingdomBuildingLevels(this.db, kingdomId);
    if (requirementViews(levels, recipe.requires).some((view) => !view.met))
      throw new Error("BUILDING_REQUIRED");

    const summaries = await this.summariesByKey(recipeItemKeys(recipe));
    for (const key of recipeItemKeys(recipe))
      if (!summaries.has(key)) throw new Error("RECIPE_NOT_FOUND");

    let job: CraftingJobRow;
    try {
      job = await this.db.transaction(async (tx) => {
        await tx
          .select({ id: kingdoms.id })
          .from(kingdoms)
          .where(eq(kingdoms.id, kingdomId))
          .for("update");
        const [busy] = await tx
          .select({ id: craftingJobs.id })
          .from(craftingJobs)
          .where(eq(craftingJobs.kingdomId, kingdomId));
        if (busy) throw new Error("CRAFTING_BUSY");

        const consumed: ConsumedStack[] = [];
        const gradesUsed: MaterialGrade[] = [];
        for (const ingredient of recipe.inputs) {
          const needed = ingredient.quantity * times;
          if (!isLineIngredient(ingredient)) {
            const summary = summaries.get(ingredient.itemKey)!;
            await takeStack(tx, kingdomId, summary.itemId, needed);
            consumed.push({ itemId: summary.itemId, quantity: needed });
            continue;
          }
          const grades = gradesAtLeast(ingredient.minGrade);
          const stacks = await this.heldByItemId(
            kingdomId,
            grades.map(
              (grade) =>
                summaries.get(gradedItemKey(ingredient.line, grade))!.itemId,
            ),
            tx,
          );
          let remaining = needed;
          for (const grade of grades) {
            if (remaining <= 0) break;
            const summary = summaries.get(
              gradedItemKey(ingredient.line, grade),
            )!;
            const available = stacks.get(summary.itemId) ?? 0;
            if (available <= 0) continue;
            const take = Math.min(available, remaining);
            await takeStack(tx, kingdomId, summary.itemId, take);
            consumed.push({ itemId: summary.itemId, quantity: take });
            gradesUsed.push(grade);
            remaining -= take;
          }
          if (remaining > 0) throw new Error("NOT_ENOUGH_MATERIALS");
        }

        const outputItem = recipe.outputLine
          ? summaries.get(
              gradedItemKey(recipe.outputLine, lowestGrade(gradesUsed)),
            )!
          : summaries.get(recipe.outputKey!)!;

        const startedAt = new Date();
        const [inserted] = await tx
          .insert(craftingJobs)
          .values({
            kingdomId,
            recipeKey,
            times,
            outputItemId: outputItem.itemId,
            outputQuantity: recipe.outputQuantity * times,
            inputs: consumed,
            startedAt,
            finishesAt: new Date(
              startedAt.getTime() + recipe.seconds * times * 1000,
            ),
          })
          .returning();
        return inserted!;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new Error("CRAFTING_BUSY");
      throw error;
    }

    scheduleCraftingCompletion(job.id, job.finishesAt);
    await this.notifyInventory(kingdomId);
    return this.jobView(job);
  }

  async completeJob(jobId: string): Promise<CraftingCompleted | null> {
    const outcome = await this.db.transaction(async (tx) => {
      const [job] = await tx
        .select()
        .from(craftingJobs)
        .where(eq(craftingJobs.id, jobId))
        .for("update");
      if (!job) return null;
      if (job.finishesAt.getTime() > Date.now() + COMPLETE_EARLY_TOLERANCE_MS)
        return { early: job.finishesAt } as const;

      await this.items.grantItem(
        job.kingdomId,
        job.outputItemId,
        job.outputQuantity,
        tx,
      );
      await tx.delete(craftingJobs).where(eq(craftingJobs.id, job.id));
      return { job } as const;
    });

    if (!outcome) return null;
    if ("early" in outcome) {
      scheduleCraftingCompletion(jobId, outcome.early);
      return null;
    }

    const { job } = outcome;
    const output = await this.summaryById(job.outputItemId);
    const completed: CraftingCompleted = {
      jobId: job.id,
      recipeKey: job.recipeKey,
      itemId: job.outputItemId,
      name: output?.name ?? "",
      iconKey: output?.iconKey ?? "",
      rarity: output?.rarity ?? "common",
      quantity: job.outputQuantity,
    };
    const playerId = await this.notifyInventory(job.kingdomId);
    if (playerId) roomRegistry.sendCraftingCompleted(playerId, completed);
    return completed;
  }

  async cancel(kingdomId: string): Promise<void> {
    const cancelledJobId = await this.db.transaction(async (tx) => {
      await tx
        .select({ id: kingdoms.id })
        .from(kingdoms)
        .where(eq(kingdoms.id, kingdomId))
        .for("update");
      const [job] = await tx
        .select()
        .from(craftingJobs)
        .where(eq(craftingJobs.kingdomId, kingdomId))
        .for("update");
      if (!job) throw new Error("NO_CRAFTING_JOB");
      for (const input of job.inputs)
        await this.items.grantItem(kingdomId, input.itemId, input.quantity, tx);
      await tx.delete(craftingJobs).where(eq(craftingJobs.id, job.id));
      return job.id;
    });
    cancelCraftingCompletion(cancelledJobId);
    await this.notifyInventory(kingdomId);
  }

  private async notifyInventory(kingdomId: string): Promise<string | null> {
    const [owner] = await this.db
      .select({ playerId: kingdoms.playerId })
      .from(kingdoms)
      .where(eq(kingdoms.id, kingdomId));
    if (owner?.playerId) roomRegistry.sendInventoryChanged(owner.playerId);
    return owner?.playerId ?? null;
  }

  private async jobView(job: CraftingJobRow): Promise<CraftingJobView> {
    const output = await this.summaryById(job.outputItemId);
    return {
      id: job.id,
      recipeKey: job.recipeKey,
      times: job.times,
      output: {
        itemId: job.outputItemId,
        key: output?.key ?? "",
        name: output?.name ?? "",
        iconKey: output?.iconKey ?? "",
        rarity: output?.rarity ?? "common",
        quantity: job.outputQuantity,
      },
      startedAt: job.startedAt.toISOString(),
      finishesAt: job.finishesAt.toISOString(),
    };
  }

  private async summaryById(itemId: string): Promise<ItemSummary | undefined> {
    const [row] = await this.db
      .select(summaryColumns)
      .from(items)
      .where(eq(items.id, itemId));
    return row;
  }

  private async summariesByKey(
    keys: readonly string[],
  ): Promise<Map<string, ItemSummary>> {
    if (keys.length === 0) return new Map();
    const rows = await this.db
      .select(summaryColumns)
      .from(items)
      .where(inArray(items.key, [...keys]));
    return new Map(rows.map((row) => [row.key, row]));
  }

  private async heldByItemId(
    kingdomId: string,
    itemIds: readonly string[],
    executor: Pick<DB, "select"> = this.db,
  ): Promise<Map<string, number>> {
    if (itemIds.length === 0) return new Map();
    const rows = await executor
      .select({
        itemId: kingdomInventory.itemId,
        quantity: kingdomInventory.quantity,
      })
      .from(kingdomInventory)
      .where(
        and(
          eq(kingdomInventory.kingdomId, kingdomId),
          inArray(kingdomInventory.itemId, [...itemIds]),
        ),
      );
    return new Map(rows.map((row) => [row.itemId, row.quantity]));
  }
}

const summaryColumns = {
  itemId: items.id,
  key: items.key,
  name: items.name,
  iconKey: items.iconKey,
  rarity: items.rarity,
};

async function takeStack(
  tx: Pick<DB, "update">,
  kingdomId: string,
  itemId: string,
  quantity: number,
): Promise<void> {
  const [taken] = await tx
    .update(kingdomInventory)
    .set({
      quantity: sql`${kingdomInventory.quantity} - ${quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(kingdomInventory.kingdomId, kingdomId),
        eq(kingdomInventory.itemId, itemId),
        gte(kingdomInventory.quantity, quantity),
      ),
    )
    .returning({ quantity: kingdomInventory.quantity });
  if (!taken) throw new Error("NOT_ENOUGH_MATERIALS");
}

function inputView(
  ingredient: RecipeIngredient,
  summaries: ReadonlyMap<string, ItemSummary>,
  held: ReadonlyMap<string, number>,
): RecipeInputView | null {
  if (!isLineIngredient(ingredient)) {
    const summary = summaries.get(ingredient.itemKey);
    if (!summary) return null;
    return {
      ...summary,
      quantity: ingredient.quantity,
      held: held.get(summary.itemId) ?? 0,
      minGrade: null,
      gradeLabel: "",
    };
  }
  const grades = gradesAtLeast(ingredient.minGrade);
  const lowest = summaries.get(gradedItemKey(ingredient.line, grades[0]!));
  if (!lowest) return null;
  let total = 0;
  for (const grade of grades) {
    const summary = summaries.get(gradedItemKey(ingredient.line, grade));
    if (summary) total += held.get(summary.itemId) ?? 0;
  }
  const openEnded =
    ingredient.minGrade !== MATERIAL_GRADES[MATERIAL_GRADES.length - 1];
  return {
    itemId: lowest.itemId,
    key: ingredient.line,
    name: GRADED_LINES[ingredient.line].name,
    iconKey: lowest.iconKey,
    rarity: GRADE_RARITY[ingredient.minGrade],
    quantity: ingredient.quantity,
    held: total,
    minGrade: ingredient.minGrade,
    gradeLabel: `${GRADE_LABEL[ingredient.minGrade]}${openEnded ? "+" : ""}`,
  };
}

function outputSummary(
  recipe: Recipe,
  summaries: ReadonlyMap<string, ItemSummary>,
): (ItemSummary & { quantity: number; graded: boolean }) | null {
  if (recipe.outputLine) {
    const base = summaries.get(
      gradedItemKey(recipe.outputLine, MATERIAL_GRADES[0]),
    );
    if (!base) return null;
    return {
      itemId: base.itemId,
      key: recipe.outputLine,
      name: GRADED_LINES[recipe.outputLine].name,
      iconKey: base.iconKey,
      rarity: "common",
      quantity: recipe.outputQuantity,
      graded: true,
    };
  }
  const summary = recipe.outputKey ? summaries.get(recipe.outputKey) : null;
  return summary
    ? { ...summary, quantity: recipe.outputQuantity, graded: false }
    : null;
}

function recipeItemKeys(recipe: Recipe): string[] {
  const keys: string[] = [];
  if (recipe.outputKey) keys.push(recipe.outputKey);
  if (recipe.outputLine)
    for (const grade of MATERIAL_GRADES)
      keys.push(gradedItemKey(recipe.outputLine, grade));
  for (const ingredient of recipe.inputs) {
    if (!isLineIngredient(ingredient)) keys.push(ingredient.itemKey);
    else
      for (const grade of gradesAtLeast(ingredient.minGrade))
        keys.push(gradedItemKey(ingredient.line, grade));
  }
  return keys;
}
