import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../registry/room.registry.js", () => ({
  roomRegistry: {
    broadcastCombatantEffects: vi.fn(),
    worldRoom: {},
    worldRoomGeneration: 1,
  },
}));

import { roomRegistry } from "../registry/room.registry.js";
import { equippedFixture } from "../test/skill-fixtures.js";
import type { BattleArmy } from "./battle.service.js";
import {
  forgetMomentum,
  noteCharge,
  registerMomentum,
  setArmyInMelee,
} from "./combat-speed.js";
import {
  battleArmyEffects,
  publishEffects,
  skillsInBattle,
  worldEffects,
} from "./march-effects.js";
import { momentumProfile } from "./skill-effect.js";

const now = 1_000_000;
let armySeq = 0;

function army(overrides: Partial<BattleArmy> = {}): BattleArmy {
  return {
    id: `effects_army_${++armySeq}`,
    troopGroups: [],
    statuses: [],
    skills: [],
    modifiers: [],
    eliminated: false,
    disengaged: false,
    rage: 0,
    ...overrides,
  } as unknown as BattleArmy;
}

const broadcast = vi.mocked(roomRegistry.broadcastCombatantEffects);

beforeEach(() => {
  broadcast.mockClear();
});

describe("battleArmyEffects", () => {
  it("groups one skill's stat changes into a single buff", () => {
    const charge = equippedFixture("Companion's Charge");
    const rider = army({
      skills: [charge],
      modifiers: [
        {
          stat: "marchSpeed",
          percent: 30,
          expiresAt: now + 3_000,
          skillId: charge.skillId,
        },
        {
          stat: "attack",
          percent: 10,
          expiresAt: now + 2_000,
          skillId: charge.skillId,
        },
      ],
    });

    const effects = battleArmyEffects(rider, skillsInBattle([rider]), now);

    expect(effects).toEqual([
      {
        key: `buff:${charge.skillId}`,
        kind: "buff",
        name: "Companion's Charge",
        iconKey: charge.iconKey,
        stacks: 0,
        expiresAt: now + 3_000,
        lines: [
          { stat: "marchSpeed", amount: 30, flat: false },
          { stat: "attack", amount: 10, flat: false },
        ],
        detail: "",
      },
    ]);
  });

  it("names an enemy's debuff after the enemy skill", () => {
    const curse = equippedFixture("Companion's Charge");
    const caster = army({ skills: [curse] });
    const victim = army({
      modifiers: [
        {
          stat: "defense",
          percent: -15,
          expiresAt: now + 5_000,
          skillId: curse.skillId,
          harmful: true,
        },
      ],
      statuses: [{ status: "stun", expiresAt: now + 1_000 }],
    });

    const effects = battleArmyEffects(
      victim,
      skillsInBattle([caster, victim]),
      now,
    );

    expect(effects.map((effect) => [effect.kind, effect.name])).toEqual([
      ["debuff", "Companion's Charge"],
      ["control", "Stun"],
    ]);
  });

  it("counts damage over time stacks by flavor", () => {
    const victim = army({
      dots: [
        {
          flavor: "poison",
          sourceArmyId: "a",
          skillId: "s",
          damageType: "magical",
          remaining: 50,
          tickMs: 1000,
          nextTickAt: now,
          expiresAt: now + 4_000,
        },
        {
          flavor: "poison",
          sourceArmyId: "b",
          skillId: "s",
          damageType: "magical",
          remaining: 50,
          tickMs: 1000,
          nextTickAt: now,
          expiresAt: now + 6_000,
        },
        {
          flavor: "bleed",
          sourceArmyId: "a",
          skillId: "s",
          damageType: "physical",
          remaining: 0,
          tickMs: 1000,
          nextTickAt: now,
          expiresAt: now + 6_000,
        },
      ],
    });

    const effects = battleArmyEffects(victim, new Map(), now);

    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({
      key: "dot:poison",
      kind: "dot",
      stacks: 2,
      expiresAt: now + 6_000,
    });
  });

  it("shows the melee slow while in melee", () => {
    const brawler = army();
    setArmyInMelee(brawler.id, true);
    const effects = battleArmyEffects(brawler, new Map(), now);
    setArmyInMelee(brawler.id, false);

    expect(effects).toEqual([
      expect.objectContaining({ key: "debuff:melee", kind: "debuff" }),
    ]);
    expect(effects[0]!.lines[0]!.amount).toBeLessThan(0);
  });

  it("shows momentum stacks with every stat they grant", () => {
    const hammer = equippedFixture("Hammer's Momentum");
    const rider = army({ skills: [hammer], momentumStacks: 4 });
    registerMomentum(rider.id, {
      ...momentumProfile([hammer])!,
      since: new Date(now - 8_000).toISOString(),
    });

    const [momentum] = battleArmyEffects(rider, skillsInBattle([rider]), now);
    forgetMomentum(rider.id);

    expect(momentum).toMatchObject({
      kind: "buff",
      name: "Hammer's Momentum",
      stacks: 4,
      expiresAt: 0,
    });
    expect(momentum!.lines.map((line) => line.stat).sort()).toEqual(
      ["cavalryAttack", "chargeDamage", "marchSpeed"].sort(),
    );
    expect(
      momentum!.lines.find((line) => line.stat === "marchSpeed")!.amount,
    ).toBe(8);
  });

  it("falls back to world effects once the army leaves the battle", () => {
    const gone = army({
      disengaged: true,
      modifiers: [
        { stat: "attack", percent: 10, expiresAt: now + 3_000, skillId: "x" },
      ],
    });
    expect(battleArmyEffects(gone, new Map(), now)).toEqual([]);
    expect(worldEffects(gone.id, null, now)).toEqual([]);
  });
});

describe("formation effects", () => {
  function row(formation: string, phase: string, endsAt: number | null) {
    return {
      formation,
      formationPhase: phase,
      formationPhaseEndsAt: endsAt === null ? null : new Date(endsAt),
      formationFacing: 0,
    };
  }

  it("counts down a formation that is still forming", () => {
    const [wedge] = worldEffects(
      `formation_${++armySeq}`,
      row("wedge", "forming", now + 3_000),
      now,
    );
    expect(wedge).toMatchObject({
      key: "formation:wedge",
      name: "Wedge",
      detail: "Forming",
      expiresAt: now + 3_000,
    });
  });

  it("shows a spear wall's front and rear damage taken", () => {
    const [wall] = worldEffects(
      `formation_${++armySeq}`,
      row("spear_wall", "formed", null),
      now,
    );
    expect(wall!.name).toBe("Spear Wall");
    expect(wall!.detail).toBe("Stops charges from the front");
    expect(wall!.lines).toEqual([
      { stat: "frontDamageTaken", amount: -30, flat: false },
      { stat: "frontCavalryDamageTaken", amount: -55, flat: false },
      { stat: "rearDamageTaken", amount: 70, flat: false },
    ]);
  });

  it("says whether a formed wedge can charge", () => {
    const fresh = `formation_${++armySeq}`;
    expect(
      worldEffects(fresh, row("wedge", "formed", null), now)[0]!.detail,
    ).toBe("Charge ready");

    const spent = `formation_${++armySeq}`;
    noteCharge(spent, now - 4_000);
    expect(
      worldEffects(spent, row("wedge", "formed", null), now)[0],
    ).toMatchObject({
      detail: "Charge recharging",
      expiresAt: now + 6_000,
    });

    const hammer = equippedFixture("Hammer's Momentum");
    const building = `formation_${++armySeq}`;
    registerMomentum(building, {
      ...momentumProfile([hammer])!,
      since: new Date(now - 4_000).toISOString(),
    });
    const effects = worldEffects(building, row("wedge", "formed", null), now);
    forgetMomentum(building);
    expect(effects.map((effect) => effect.name)).toEqual([
      "Hammer's Momentum",
      "Wedge",
    ]);
    expect(effects[1]!.detail).toBe("Charge at 5 stacks");
  });
});

describe("publishEffects", () => {
  const shield = {
    key: "buff:shield",
    kind: "buff" as const,
    name: "Shield",
    iconKey: "",
    stacks: 0,
    expiresAt: 0,
    lines: [],
    detail: "",
  };

  it("sends only changes and one clear when effects end", () => {
    const combatantId = `publish_${++armySeq}`;

    publishEffects([{ combatantId, effects: [] }], ["m"]);
    expect(broadcast).not.toHaveBeenCalled();

    publishEffects([{ combatantId, effects: [shield] }], ["m"]);
    publishEffects([{ combatantId, effects: [shield] }], ["m"]);
    expect(broadcast).toHaveBeenCalledTimes(1);

    publishEffects([{ combatantId, effects: [] }], ["m"]);
    publishEffects([{ combatantId, effects: [] }], ["m"]);
    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(broadcast).toHaveBeenLastCalledWith(
      [{ combatantId, effects: [] }],
      ["m"],
    );
  });
});
