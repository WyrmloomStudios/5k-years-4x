import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("../schedulers/crafting.scheduler.js", () => ({
  scheduleCraftingCompletion: vi.fn(),
  cancelCraftingCompletion: vi.fn(),
  rescheduleAllPendingCrafting: vi.fn(),
}));

import { BUILDING_DEFINITIONS } from "../config/building.config.js";
import {
  RECIPES,
  isLineIngredient,
  recipeByKey,
} from "../config/crafting.config.js";
import { GRADED_LINES, gradedItemKey } from "../config/material.config.js";
import { MATERIAL_GRADES } from "../config/resource-node.config.js";
import {
  buildings,
  craftingJobs,
  items,
  kingdomInventory,
} from "../db/schema.js";
import {
  AMMUNITION_ITEMS,
  CRAFTING_MATERIALS,
  GEAR_ITEMS,
  MATERIAL_ITEMS,
  REFINED_ITEMS,
  STATIC_ITEMS,
  seedStaticItems,
} from "../db/seeds/item-seed.seed.js";
import craftingRoutes from "../routes/crafting.controller.js";
import {
  cancelCraftingCompletion,
  scheduleCraftingCompletion,
} from "../schedulers/crafting.scheduler.js";
import { authHeader, buildTestApp } from "../test/app.js";
import { createKingdom, testDb } from "../test/db.js";
import { CraftingService } from "./crafting.service.js";

const crafting = new CraftingService(testDb);
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp([{ plugin: craftingRoutes, prefix: "/crafting" }]);
});

beforeEach(async () => {
  await seedStaticItems(testDb);
  vi.mocked(scheduleCraftingCompletion).mockClear();
  vi.mocked(cancelCraftingCompletion).mockClear();
});

afterAll(async () => {
  await app.close();
});

async function itemId(key: string): Promise<string> {
  const [row] = await testDb
    .select({ id: items.id })
    .from(items)
    .where(eq(items.key, key));
  if (!row) throw new Error(`no item ${key}`);
  return row.id;
}

async function stock(kingdomId: string, key: string, quantity: number) {
  await testDb
    .insert(kingdomInventory)
    .values({ kingdomId, itemId: await itemId(key), quantity });
}

async function heldCount(kingdomId: string, key: string): Promise<number> {
  const [row] = await testDb
    .select({ quantity: kingdomInventory.quantity })
    .from(kingdomInventory)
    .where(
      and(
        eq(kingdomInventory.kingdomId, kingdomId),
        eq(kingdomInventory.itemId, await itemId(key)),
      ),
    );
  return row?.quantity ?? 0;
}

async function building(kingdomId: string, type: string, level: number) {
  await testDb.insert(buildings).values({
    kingdomId,
    type: type as typeof buildings.$inferInsert.type,
    level,
    x: Math.random() * 100,
    z: Math.random() * 100,
  });
}

async function workshopKingdom() {
  const kingdom = await createKingdom();
  for (const type of ["farm", "lumber_mill", "mine", "smithy"])
    await building(kingdom.id, type, 5);
  return kingdom;
}

async function finish(jobId: string) {
  await testDb
    .update(craftingJobs)
    .set({ finishesAt: new Date(Date.now() - 1) })
    .where(eq(craftingJobs.id, jobId));
  return crafting.completeJob(jobId);
}

async function craftNow(kingdomId: string, recipeKey: string, times = 1) {
  const job = await crafting.craft(kingdomId, recipeKey, times);
  await finish(job.id);
}

describe("recipe config", () => {
  const seeded = new Set(
    [
      ...STATIC_ITEMS,
      ...GEAR_ITEMS,
      ...CRAFTING_MATERIALS,
      ...AMMUNITION_ITEMS,
      ...MATERIAL_ITEMS,
      ...REFINED_ITEMS,
    ].map((item) => item.key),
  );

  it("only names items and graded lines that exist in the seed", () => {
    for (const recipe of RECIPES) {
      if (recipe.outputKey)
        expect(seeded, recipe.key).toContain(recipe.outputKey);
      if (recipe.outputLine)
        for (const grade of MATERIAL_GRADES)
          expect(seeded, recipe.key).toContain(
            gradedItemKey(recipe.outputLine, grade),
          );
      for (const input of recipe.inputs) {
        if (isLineIngredient(input)) {
          expect(GRADED_LINES, recipe.key).toHaveProperty(input.line);
          expect(seeded, recipe.key).toContain(
            gradedItemKey(input.line, input.minGrade),
          );
        } else expect(seeded, recipe.key).toContain(input.itemKey);
      }
    }
  });

  it("has unique keys, positive amounts, a craft time and one output", () => {
    const keys = RECIPES.map((recipe) => recipe.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const recipe of RECIPES) {
      expect(
        Boolean(recipe.outputKey) !== Boolean(recipe.outputLine),
        recipe.key,
      ).toBe(true);
      expect(recipe.outputQuantity).toBeGreaterThan(0);
      expect(recipe.seconds, recipe.key).toBeGreaterThan(0);
      expect(recipe.inputs.length).toBeGreaterThan(0);
      if (recipe.outputLine)
        expect(recipe.inputs.some(isLineIngredient), recipe.key).toBe(true);
      for (const input of recipe.inputs) {
        expect(input.quantity).toBeGreaterThan(0);
        if (!isLineIngredient(input))
          expect(input.itemKey).not.toBe(recipe.outputKey);
      }
    }
  });

  it("only requires buildings that exist", () => {
    for (const recipe of RECIPES)
      for (const [type, level] of Object.entries(recipe.requires ?? {})) {
        expect(BUILDING_DEFINITIONS, recipe.key).toHaveProperty(type);
        expect(level).toBeGreaterThan(0);
      }
  });
});

describe("timed crafting", () => {
  it("takes the inputs up front and finishes after the recipe time × times", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "rough_copper_ore", 3);
    await stock(kingdom.id, "rough_tin_ore", 4);
    await stock(kingdom.id, "coal", 5);

    const job = await crafting.craft(kingdom.id, "smelt_bronze", 3);

    expect(await heldCount(kingdom.id, "rough_copper_ore")).toBe(0);
    expect(await heldCount(kingdom.id, "rough_tin_ore")).toBe(1);
    expect(await heldCount(kingdom.id, "coal")).toBe(2);
    expect(await heldCount(kingdom.id, "rough_bronze_bar")).toBe(0);
    const duration =
      new Date(job.finishesAt).getTime() - new Date(job.startedAt).getTime();
    expect(duration).toBe(recipeByKey("smelt_bronze")!.seconds * 3 * 1000);
    expect(job.output).toMatchObject({ key: "rough_bronze_bar", quantity: 3 });
    expect(scheduleCraftingCompletion).toHaveBeenCalledWith(
      job.id,
      new Date(job.finishesAt),
    );
  });

  it("grants nothing before the timer and the output after it", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "flax", 6);
    const job = await crafting.craft(kingdom.id, "spin_bowstring", 2);

    expect(await crafting.completeJob(job.id)).toBeNull();
    expect(await heldCount(kingdom.id, "bowstring")).toBe(0);

    const completed = await finish(job.id);

    expect(completed).toMatchObject({ quantity: 2, name: "Bowstring" });
    expect(await heldCount(kingdom.id, "bowstring")).toBe(2);
    expect(await crafting.activeJob(kingdom.id)).toBeNull();
  });

  it("runs one job at a time per kingdom", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "flax", 9);
    await crafting.craft(kingdom.id, "spin_bowstring", 1);

    await expect(
      crafting.craft(kingdom.id, "spin_bowstring", 1),
    ).rejects.toThrow("CRAFTING_BUSY");
    expect(await heldCount(kingdom.id, "flax")).toBe(6);
  });

  it("refunds every input on cancel", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "rough_copper_ore", 4);
    await stock(kingdom.id, "rough_tin_ore", 4);
    await stock(kingdom.id, "coal", 4);
    const job = await crafting.craft(kingdom.id, "smelt_bronze", 4);

    await crafting.cancel(kingdom.id);

    expect(await heldCount(kingdom.id, "rough_copper_ore")).toBe(4);
    expect(await heldCount(kingdom.id, "coal")).toBe(4);
    expect(await crafting.activeJob(kingdom.id)).toBeNull();
    expect(cancelCraftingCompletion).toHaveBeenCalledWith(job.id);
    await expect(crafting.cancel(kingdom.id)).rejects.toThrow(
      "NO_CRAFTING_JOB",
    );
  });

  it("takes nothing when any input is short", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "rough_copper_ore", 2);
    await stock(kingdom.id, "rough_tin_ore", 2);
    await stock(kingdom.id, "coal", 1);

    await expect(crafting.craft(kingdom.id, "smelt_bronze", 2)).rejects.toThrow(
      "NOT_ENOUGH_MATERIALS",
    );

    expect(await heldCount(kingdom.id, "rough_copper_ore")).toBe(2);
    expect(await heldCount(kingdom.id, "coal")).toBe(1);
    expect(await crafting.activeJob(kingdom.id)).toBeNull();
  });

  it("chains refining into gear", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "ash_logs", 2);
    await stock(kingdom.id, "flax", 3);
    await stock(kingdom.id, "scrap_leather", 1);

    await craftNow(kingdom.id, "shape_bow_stave");
    await craftNow(kingdom.id, "spin_bowstring");
    await craftNow(kingdom.id, "cut_leather_strips");
    await craftNow(kingdom.id, "string_ranger_bow");

    expect(await heldCount(kingdom.id, "ranger_bow")).toBe(1);
    expect(await heldCount(kingdom.id, "leather_strips")).toBe(2);
  });

  it("rejects unknown recipes and bad counts", async () => {
    const kingdom = await workshopKingdom();

    await expect(
      crafting.craft(kingdom.id, "no_such_recipe", 1),
    ).rejects.toThrow("RECIPE_NOT_FOUND");
    await expect(crafting.craft(kingdom.id, "smelt_bronze", 0)).rejects.toThrow(
      "INVALID_TIMES",
    );
  });

  it("lists every recipe with its time, held amounts and how many can be made", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "rough_copper_ore", 7);
    await stock(kingdom.id, "rough_tin_ore", 4);
    await stock(kingdom.id, "coal", 9);

    const recipes = await crafting.listRecipes(kingdom.id);
    const bronze = recipes.find((recipe) => recipe.key === "smelt_bronze")!;

    expect(recipes).toHaveLength(RECIPES.length);
    expect(bronze.craftable).toBe(4);
    expect(bronze.unlocked).toBe(true);
    expect(bronze.seconds).toBe(recipeByKey("smelt_bronze")!.seconds);
    expect(bronze.inputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: "rough_copper_ore",
          quantity: 1,
          held: 7,
        }),
      ]),
    );
  });
});

describe("graded refining", () => {
  it("smelts bars at the grade of the lowest ore used, lowest grades first", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "iron_ore_serviceable", 1);
    await stock(kingdom.id, "iron_ore_quality", 3);
    await stock(kingdom.id, "coal", 1);

    await craftNow(kingdom.id, "smelt_iron");

    expect(await heldCount(kingdom.id, "iron_bar_serviceable")).toBe(1);
    expect(await heldCount(kingdom.id, "iron_ore_serviceable")).toBe(0);
    expect(await heldCount(kingdom.id, "iron_ore_quality")).toBe(2);
  });

  it("leaves better ore alone when lower grades cover the recipe", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "iron_ore_salvaged", 4);
    await stock(kingdom.id, "iron_ore_quality", 4);
    await stock(kingdom.id, "coal", 2);

    await craftNow(kingdom.id, "smelt_iron", 2);

    expect(await heldCount(kingdom.id, "iron_bar_salvaged")).toBe(2);
    expect(await heldCount(kingdom.id, "iron_ore_salvaged")).toBe(0);
    expect(await heldCount(kingdom.id, "iron_ore_quality")).toBe(4);
  });

  it("refuses materials below a recipe's minimum grade", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "iron_bar_serviceable", 10);
    await stock(kingdom.id, "leather_strips", 4);

    await expect(
      crafting.craft(kingdom.id, "forge_fine_iron_longsword", 1),
    ).rejects.toThrow("NOT_ENOUGH_MATERIALS");
    expect(await heldCount(kingdom.id, "iron_bar_serviceable")).toBe(10);

    await stock(kingdom.id, "iron_bar_quality", 3);
    await craftNow(kingdom.id, "forge_fine_iron_longsword");

    expect(await heldCount(kingdom.id, "fine_iron_longsword")).toBe(1);
    expect(await heldCount(kingdom.id, "iron_bar_quality")).toBe(0);
    expect(await heldCount(kingdom.id, "iron_bar_serviceable")).toBe(10);
  });

  it("refunds the exact grades taken on cancel", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "hide_salvaged", 1);
    await stock(kingdom.id, "hide_superior", 3);
    await crafting.craft(kingdom.id, "tan_leather", 2);

    expect(await heldCount(kingdom.id, "hide_salvaged")).toBe(0);
    expect(await heldCount(kingdom.id, "hide_superior")).toBe(0);
    await crafting.cancel(kingdom.id);

    expect(await heldCount(kingdom.id, "hide_salvaged")).toBe(1);
    expect(await heldCount(kingdom.id, "hide_superior")).toBe(3);
  });

  it("lists a graded input with the held total across qualifying grades", async () => {
    const kingdom = await workshopKingdom();
    await stock(kingdom.id, "iron_bar_salvaged", 2);
    await stock(kingdom.id, "iron_bar_serviceable", 1);
    await stock(kingdom.id, "iron_bar_quality", 5);

    const recipes = await crafting.listRecipes(kingdom.id);
    const fine = recipes.find(
      (recipe) => recipe.key === "forge_fine_iron_longsword",
    )!;
    const plain = recipes.find(
      (recipe) => recipe.key === "forge_iron_longsword",
    )!;
    const smelt = recipes.find((recipe) => recipe.key === "smelt_iron")!;

    expect(fine.inputs[0]).toMatchObject({
      key: "iron_bar",
      name: "Iron Bar",
      held: 5,
      minGrade: "quality",
      gradeLabel: "Quality+",
    });
    expect(plain.inputs[0]).toMatchObject({ held: 8, gradeLabel: "Salvaged+" });
    expect(smelt.output).toMatchObject({ key: "iron_bar", graded: true });
  });
});

describe("building requirements", () => {
  it("refuses recipes the kingdom's buildings do not unlock", async () => {
    const kingdom = await createKingdom();
    await stock(kingdom.id, "flax", 3);

    await expect(
      crafting.craft(kingdom.id, "spin_bowstring", 1),
    ).rejects.toThrow("BUILDING_REQUIRED");
    const [listed] = (await crafting.listRecipes(kingdom.id)).filter(
      (recipe) => recipe.key === "spin_bowstring",
    );
    expect(listed!.unlocked).toBe(false);
    expect(listed!.requirements).toEqual([
      { building: "farm", label: "Farm", level: 1, have: 0, met: false },
    ]);

    await building(kingdom.id, "farm", 1);
    await craftNow(kingdom.id, "spin_bowstring");

    expect(await heldCount(kingdom.id, "bowstring")).toBe(1);
  });

  it("counts the highest building of a type", async () => {
    const kingdom = await createKingdom();
    await building(kingdom.id, "mine", 1);
    await building(kingdom.id, "mine", 3);
    await stock(kingdom.id, "iron_ore_salvaged", 2);
    await stock(kingdom.id, "coal", 1);

    await craftNow(kingdom.id, "smelt_iron");

    expect(await heldCount(kingdom.id, "iron_bar_salvaged")).toBe(1);
  });
});

describe("crafting routes", () => {
  it("starts, reports, refuses a second job, locks and cancels over REST", async () => {
    const kingdom = await workshopKingdom();
    const auth = authHeader(app, kingdom.playerId!, kingdom.id);
    await stock(kingdom.id, "flax", 6);

    const started = await app.inject({
      method: "POST",
      url: "/crafting/craft",
      headers: auth,
      payload: { recipeKey: "spin_bowstring" },
    });
    const busy = await app.inject({
      method: "POST",
      url: "/crafting/craft",
      headers: auth,
      payload: { recipeKey: "spin_bowstring" },
    });
    const listed = await app.inject({
      method: "GET",
      url: "/crafting/recipes",
      headers: auth,
    });
    const cancelled = await app.inject({
      method: "POST",
      url: "/crafting/cancel",
      headers: auth,
    });

    const locked = await createKingdom();
    const lockedResponse = await app.inject({
      method: "POST",
      url: "/crafting/craft",
      headers: authHeader(app, locked.playerId!, locked.id),
      payload: { recipeKey: "spin_bowstring" },
    });

    expect(started.statusCode).toBe(200);
    expect(started.json().job.output).toMatchObject({ quantity: 1 });
    expect(busy.statusCode).toBe(409);
    expect(listed.json().recipes).toHaveLength(RECIPES.length);
    expect(listed.json().job.recipeKey).toBe("spin_bowstring");
    expect(cancelled.statusCode).toBe(200);
    expect(await heldCount(kingdom.id, "flax")).toBe(6);
    expect(lockedResponse.statusCode).toBe(403);
    expect(lockedResponse.json().error).toBe("BUILDING_REQUIRED");
  });
});
