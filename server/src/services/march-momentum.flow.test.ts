import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
import {
  commanders,
  kingdomCommanders,
  kingdomCommanderSkills,
  kingdomTroops,
  marches,
  skills,
  troops,
  troopStats,
} from "../db/schema.js";
import type { SkillEffect } from "../db/schema.js";
import { statBuff, table } from "../db/seeds/skill-effect.builders.js";
import { STATIC_SKILLS } from "../db/seeds/skill-seed.seed.js";
import { cancelMarchSchedule } from "../schedulers/march.scheduler.js";
import { runMomentumTick } from "../jobs/march-momentum.job.js";
import { createKingdom, testDb } from "../test/db.js";
import {
  forgetMomentum,
  momentumLossReason,
  momentumOf,
  momentumStacks,
  registerMomentum,
} from "./combat-speed.js";
import { MarchService } from "./march.service.js";

const svc = new MarchService(testDb);
let troopId: string;
let seq = 0;
const sentMarchIds: string[] = [];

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
      name: "Momentum Test Cavalry",
      faction: "human",
      type: "cavalry",
      tier: 4_000_000 + Math.floor(Math.random() * 1_000_000),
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

async function ownedCommander(
  kingdomId: string,
  secondarySkill?: string,
  extraEffects: SkillEffect[] = [],
) {
  const [commander] = await testDb
    .insert(commanders)
    .values({
      name: `Momentum Test Cmdr ${++seq}_${Date.now()}`,
      type: ["cavalry"],
      hexIconKey: "x",
      hexLockedKey: "x",
      backgroundIllustrationKey: "x",
      marchIconKey: "x",
      marchConfirmKey: "x",
      selectionCardKey: "x",
      specializations: [],
      strength: 1,
      dexterity: 1,
      agility: 1,
      intelligence: 1,
      siege: 1,
      leadership: 1,
    })
    .returning({ id: commanders.id });
  const [owned] = await testDb
    .insert(kingdomCommanders)
    .values({ kingdomId, commanderId: commander!.id, marchIconKey: "x" })
    .returning({ id: kingdomCommanders.id });
  if (secondarySkill) {
    const seeded = STATIC_SKILLS.find(
      (skill) => skill.name === secondarySkill,
    )!;
    const [skill] = await testDb
      .insert(skills)
      .values({
        name: `${secondarySkill} ${++seq}_${Date.now()}`.slice(0, 64),
        type: seeded.type,
        iconKey: "x",
        descriptionTemplate: "x",
        targetType: seeded.targetType,
        effects: [...seeded.effects, ...extraEffects],
      })
      .returning({ id: skills.id });
    await testDb.insert(kingdomCommanderSkills).values({
      kingdomCommanderId: owned!.id,
      skillId: skill!.id,
      slotType: "secondary",
      slotNumber: 2,
    });
  }
  return commander!.id;
}

async function sendFrom(
  secondarySkill?: string,
  extraEffects: SkillEffect[] = [],
) {
  const kingdom = await createKingdom(undefined, farSpot());
  await testDb
    .insert(kingdomTroops)
    .values({ kingdomId: kingdom.id, troopId, count: 100 });
  const commanderId = await ownedCommander(
    kingdom.id,
    secondarySkill,
    extraEffects,
  );
  const sent = await svc.sendMarch({
    kingdomId: kingdom.id,
    endX: kingdom.mapX + 500,
    endY: kingdom.mapY,
    commanderId,
    troops: { [troopId]: 40 },
  });
  sentMarchIds.push(sent.marchId);
  const [march] = await testDb
    .select()
    .from(marches)
    .where(eq(marches.id, sent.marchId));
  return march!;
}

describe("Hammer's Momentum on the world map", () => {
  it("records the momentum clock on a march its commander leads", async () => {
    const march = await sendFrom("Hammer's Momentum");

    expect(march.momentum).toMatchObject({
      tickSeconds: 2,
      maxStacks: 10,
      speedPerStackPercent: 2,
    });
    expect(march.momentum!.since).not.toBeNull();
    expect(momentumOf(march.id)).toEqual(march.momentum);
  });

  it("records the permanent speed bonus the march was sent with", async () => {
    const plain = await sendFrom("Hammer's Momentum");
    const geared = await sendFrom("Hammer's Momentum", [
      statBuff("marchSpeed", table(10, 10, 10, 10, 10)),
    ]);

    expect(plain.standingSpeedPercent).toBeCloseTo(0);
    expect(geared.standingSpeedPercent).toBeCloseTo(10);
    expect(geared.speedUnitsPerSecond).toBeCloseTo(
      plain.speedUnitsPerSecond * 1.1,
    );
  });

  it("leaves marches without the passive alone", async () => {
    const march = await sendFrom();

    expect(march.momentum).toBeNull();
    expect(momentumOf(march.id)).toBeUndefined();
  });

  it("does not bake the stacks into the march's sent speed", async () => {
    const withMomentum = await sendFrom("Hammer's Momentum");
    const without = await sendFrom();

    expect(withMomentum.speedUnitsPerSecond).toBeCloseTo(
      without.speedUnitsPerSecond,
    );
  });

  it("speeds the march up as stacks build", async () => {
    const march = await sendFrom("Hammer's Momentum");
    registerMomentum(march.id, {
      ...march.momentum!,
      since: new Date(Date.now() - 60_000).toISOString(),
    });

    await svc.ensurePace(march.id);

    const [retimed] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, march.id));
    expect(retimed!.paceMultiplier).toBeCloseTo(1.2);
    expect(retimed!.arrivesAt.getTime()).toBeLessThan(
      march.arrivesAt.getTime(),
    );
  });

  it("keeps a suspended clock through recovery until the march moves", async () => {
    const march = await sendFrom("Hammer's Momentum");
    await svc.saveMomentum(march.id, { ...march.momentum!, since: null });
    forgetMomentum(march.id);

    await svc.restoreAllPaces();
    expect(momentumOf(march.id)?.since).toBeNull();

    const nowMs = Date.now();
    await runMomentumTick(nowMs);

    expect(Date.parse(momentumOf(march.id)!.since!)).toBeGreaterThanOrEqual(
      nowMs,
    );
    expect((await savedMomentum(march.id)).since).toBe(
      momentumOf(march.id)!.since,
    );
  });

  async function atFullSpeed() {
    const march = await sendFrom("Hammer's Momentum");
    registerMomentum(march.id, {
      ...march.momentum!,
      since: new Date(Date.now() - 60_000).toISOString(),
    });
    const nowMs = Date.now();
    await runMomentumTick(nowMs);
    expect(momentumStacks(march.id, nowMs)).toBe(10);
    return { march, nowMs };
  }

  async function savedMomentum(marchId: string) {
    const [row] = await testDb
      .select({ momentum: marches.momentum })
      .from(marches)
      .where(eq(marches.id, marchId));
    return row!.momentum!;
  }

  it("loses its stacks when redirected back the way it came", async () => {
    const { march, nowMs } = await atFullSpeed();
    const [current] = await testDb
      .select()
      .from(marches)
      .where(eq(marches.id, march.id));
    const at = MarchService.computeCurrentPosition(current!, nowMs);
    await testDb
      .update(marches)
      .set({
        startX: at.x,
        startY: at.y,
        endX: at.x - 400,
        endY: at.y,
        pathPoints: null,
        departedAt: new Date(nowMs),
        arrivesAt: new Date(nowMs + 60_000),
      })
      .where(eq(marches.id, march.id));

    await runMomentumTick(nowMs + 500);

    expect(momentumStacks(march.id, nowMs + 500)).toBe(0);
    expect(momentumLossReason(march.id)).toBe("turn");
    expect(Date.parse((await savedMomentum(march.id)).since!)).toBe(
      nowMs + 500,
    );
  });

  it("loses its stacks once the march halts", async () => {
    const { march, nowMs } = await atFullSpeed();
    await testDb
      .update(marches)
      .set({ status: "holding" })
      .where(eq(marches.id, march.id));

    await runMomentumTick(nowMs + 500);
    expect(momentumOf(march.id)!.since).not.toBeNull();
    await runMomentumTick(nowMs + 2_500);

    expect(momentumOf(march.id)!.since).toBeNull();
    expect((await savedMomentum(march.id)).since).toBeNull();
    expect(momentumLossReason(march.id)).toBe("halt");
  });
});
