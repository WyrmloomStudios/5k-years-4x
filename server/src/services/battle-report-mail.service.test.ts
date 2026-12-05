import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", async () => {
  const { testDb } = await import("../test/db.js");
  return { db: testDb };
});
import { mail } from "../db/schema.js";
import {
  allyKingdoms,
  createItem,
  createKingdom,
  createPlayer,
  testDb,
} from "../test/db.js";
import {
  addEngagement,
  BattleState,
  type BattleArmy,
} from "./battle.service.js";
import { sendBattleReportMails } from "./battle-report-mail.service.js";

function reportArmy(
  kingdomId: string,
  healthyCount: number,
  remaining: number,
): BattleArmy & { marchId: string; kingdomId: string } {
  const marchId = randomUUID();
  return {
    id: marchId,
    marchId,
    kingdomId,
    troopGroups: [
      {
        troopId: `troop_${marchId}`,
        name: "Spearmen",
        type: "infantry",
        faction: "human",
        tier: 1,
        attack: 10,
        defense: 10,
        health: 100,
        power: 2,
        attackRange: 1,
        healthyCount: remaining,
        woundedCount: healthyCount - remaining,
        damageCarry: 0,
        healCarry: 0,
        startingHealthyCount: healthyCount,
        startingWoundedCount: 0,
        rolls: {
          hitChance: 0,
          evasionChance: 0,
          blockChance: 0,
          critChance: 0,
          critDamage: 0,
        },
      },
    ],
    rolls: {
      hitChance: 1,
      evasionChance: 0,
      blockChance: 0,
      critChance: 0,
      critDamage: 1,
    },
    statuses: [],
    skills: [],
    modifiers: [],
    invulnerable: false,
    harmless: false,
    eliminated: false,
    disengaged: false,
    troopsDirty: false,
    killsDealt: 0,
    woundedDealt: 0,
    rage: 0,
    attacksPerSecond: 1,
    attackSpeedMultiplier: 1,
    attackCredit: 0,
    standoffRadius: 1,
  };
}

async function reportPayloadFor(kingdomId: string) {
  const [row] = await testDb
    .select({ payload: mail.payload })
    .from(mail)
    .where(eq(mail.recipientKingdomId, kingdomId));
  return row!.payload as unknown as {
    viewerArmyId: string;
    opponentArmyIds: string[];
    allyArmyIds: string[];
    location: { x: number; y: number } | null;
    armies: Array<{
      armyId: string;
      allianceTag?: string;
      ownerName?: string;
      position?: { x: number; y: number };
      troops: number;
      healed: number;
      deaths: number;
      wounded: number;
      remaining: number;
      powerBefore: number;
      powerAfter: number;
      buffs: Array<{ stat: string; percent: number }>;
    }>;
  };
}

describe("battle report mail payload", () => {
  it("carries the summary the report screen draws", async () => {
    const ownPlayer = await createPlayer();
    const own = await createKingdom(ownPlayer.id);
    await allyKingdoms({ playerId: ownPlayer.id });
    const mainFoe = await createKingdom();
    const lesserFoe = await createKingdom();

    const ownArmy = reportArmy(own.id, 1000, 900);
    ownArmy.troopsHealed = 40;
    ownArmy.troopsWounded = 140;
    const mainFoeArmy = reportArmy(mainFoe.id, 800, 300);
    const lesserFoeArmy = reportArmy(lesserFoe.id, 500, 480);

    const state = new BattleState();
    state.armies.push(ownArmy, mainFoeArmy, lesserFoeArmy);
    addEngagement(state.engagements, ownArmy.id, mainFoeArmy.id);
    addEngagement(state.engagements, ownArmy.id, lesserFoeArmy.id);
    state.recordDamageDealt(lesserFoeArmy.id, ownArmy.id, 30);
    state.recordDamageDealt(ownArmy.id, mainFoeArmy.id, 500);
    state.lastPositionByArmyId.set(ownArmy.id, { x: 528, y: 669 });
    state.lastPositionByArmyId.set(mainFoeArmy.id, { x: 530, y: 671 });
    state.chronicle.prepare({
      armyId: ownArmy.id,
      bonuses: [
        {
          skill: { skillId: randomUUID(), name: "Iron Will", level: 3 },
          stat: "defense",
          percent: 10,
        },
      ],
    });

    await sendBattleReportMails(state, new Set([ownArmy.id]));

    const payload = await reportPayloadFor(own.id);
    expect(payload.viewerArmyId).toBe(ownArmy.id);
    expect(payload.opponentArmyIds).toEqual([mainFoeArmy.id, lesserFoeArmy.id]);
    expect(payload.allyArmyIds).toEqual([]);
    expect(payload.location).toEqual({ x: 528, y: 669 });

    const ownSummary = payload.armies.find(
      (army) => army.armyId === ownArmy.id,
    )!;
    expect(ownSummary.allianceTag).toBeTruthy();
    expect(ownSummary.ownerName).toBe(ownPlayer.username);
    expect(ownSummary.position).toEqual({ x: 528, y: 669 });
    expect(ownSummary).toMatchObject({
      troops: 1000,
      healed: 40,
      deaths: 0,
      wounded: 140,
      remaining: 900,
      powerBefore: 2000,
      powerAfter: 1800,
    });
    expect(ownSummary.buffs).toEqual([
      expect.objectContaining({ stat: "defense", percent: 10 }),
    ]);

    const foeSummary = payload.armies.find(
      (army) => army.armyId === mainFoeArmy.id,
    )!;
    expect(foeSummary.allianceTag).toBeUndefined();
    expect(foeSummary.buffs).toEqual([]);
  });

  it("lists the viewer's loot, plunder and commander XP", async () => {
    const own = await createKingdom();
    const foe = await createKingdom();
    const medal = await createItem({
      name: "Baldwin Medal",
      type: "medal",
      iconKey: "art/medals/baldwin",
      effect: null,
    });
    const ownArmy = reportArmy(own.id, 100, 90);
    const foeArmy = reportArmy(foe.id, 100, 0);
    const state = new BattleState();
    state.armies.push(ownArmy, foeArmy);
    addEngagement(state.engagements, ownArmy.id, foeArmy.id);
    state.creditReward(ownArmy.id, "items", medal.key, 2);
    state.creditReward(ownArmy.id, "items", medal.key, 1);
    state.creditReward(ownArmy.id, "resources", "food", 500);

    await sendBattleReportMails(state, new Set([ownArmy.id]), [
      {
        armyId: ownArmy.id,
        kingdomCommanderId: randomUUID(),
        kingdomId: own.id,
        name: "Baldwin IV",
        gainedXp: 1200,
        levelBefore: 3,
        level: 4,
        experience: 50,
        leveledUp: true,
      },
    ]);

    const [row] = await testDb
      .select({ payload: mail.payload })
      .from(mail)
      .where(eq(mail.recipientKingdomId, own.id));
    const payload = row!.payload as unknown as {
      rewards: {
        items: Array<{
          key: string;
          name: string;
          iconKey: string;
          quantity: number;
        }>;
        resources: Array<{ resource: string; amount: number }>;
      };
      commanderXp: Array<{
        name: string;
        gainedXp: number;
        leveledUp: boolean;
      }>;
    };
    expect(payload.rewards.items).toEqual([
      expect.objectContaining({
        key: medal.key,
        name: "Baldwin Medal",
        iconKey: "art/medals/baldwin",
        quantity: 3,
      }),
    ]);
    expect(payload.rewards.resources).toEqual([
      { resource: "food", amount: 500 },
    ]);
    expect(payload.commanderXp).toEqual([
      expect.objectContaining({
        name: "Baldwin IV",
        gainedXp: 1200,
        leveledUp: true,
      }),
    ]);
  });
});
