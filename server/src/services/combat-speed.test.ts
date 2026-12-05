import { describe, expect, it } from "vitest";
import { BATTLE_CONFIG } from "../config/battle.config.js";
import {
  addTimedSpeed,
  clearTimedSpeed,
  speedBonusPercent,
  combatSpeedMultiplier,
  forgetMomentum,
  momentumLossReason,
  momentumStacks,
  pacedArmyIds,
  registerMomentum,
  restartMomentum,
  samePace,
  setArmyInMelee,
  steerMomentum,
  suspendMomentum,
} from "./combat-speed.js";

let armySeq = 0;
const start = Date.parse("2026-11-02T12:00:00.000Z");

function hammerArmy(): string {
  const armyId = `speed_army_${++armySeq}`;
  registerMomentum(armyId, {
    since: new Date(start).toISOString(),
    tickSeconds: 2,
    maxStacks: 10,
    speedPerStackPercent: 2,
  });
  return armyId;
}

describe("momentum", () => {
  it("gains a stack every tick up to the cap", () => {
    const armyId = hammerArmy();
    expect(momentumStacks(armyId, start + 1_999)).toBe(0);
    expect(momentumStacks(armyId, start + 2_000)).toBe(1);
    expect(momentumStacks(armyId, start + 9_000)).toBe(4);
    expect(momentumStacks(armyId, start + 60_000)).toBe(10);
  });

  it("speeds the march by its stacks", () => {
    const armyId = hammerArmy();
    expect(combatSpeedMultiplier(armyId, start + 10_000)).toBe(1.1);
    expect(combatSpeedMultiplier(armyId, start + 60_000)).toBe(1.2);
  });

  it("drops to zero in melee and rebuilds from when the army left it", () => {
    const armyId = hammerArmy();
    setArmyInMelee(armyId, true);
    suspendMomentum(armyId);
    expect(momentumStacks(armyId, start + 60_000)).toBe(0);
    expect(combatSpeedMultiplier(armyId, start + 60_000)).toBe(
      BATTLE_CONFIG.MELEE_MOVE_SPEED_MULTIPLIER,
    );

    setArmyInMelee(armyId, false);
    restartMomentum(armyId, start + 60_000);
    expect(momentumStacks(armyId, start + 61_000)).toBe(0);
    expect(momentumStacks(armyId, start + 66_000)).toBe(3);
  });

  it("stays at zero while suspended even out of melee", () => {
    const armyId = hammerArmy();
    suspendMomentum(armyId);
    expect(momentumStacks(armyId, start + 60_000)).toBe(0);
  });

  it("is gone once forgotten", () => {
    const armyId = hammerArmy();
    forgetMomentum(armyId);
    expect(momentumStacks(armyId, start + 60_000)).toBe(0);
    expect(pacedArmyIds()).not.toContain(armyId);
  });
});

describe("steering", () => {
  const riding = start + 60_000;
  const degrees = (value: number) => (value * Math.PI) / 180;

  function fullSpeedArmy(): string {
    const armyId = hammerArmy();
    steerMomentum(armyId, 0, riding);
    return armyId;
  }

  it("keeps every stack through a gentle turn", () => {
    const armyId = fullSpeedArmy();
    expect(steerMomentum(armyId, degrees(25), riding + 500)).toBeNull();
    expect(momentumStacks(armyId, riding + 500)).toBe(10);
  });

  it("sheds half the stacks on a 90 degree turn", () => {
    const armyId = fullSpeedArmy();
    expect(steerMomentum(armyId, degrees(90), riding + 500)).not.toBeNull();
    expect(momentumStacks(armyId, riding + 500)).toBe(5);
    expect(momentumLossReason(armyId)).toBe("turn");
  });

  it("loses everything turning around", () => {
    const armyId = fullSpeedArmy();
    steerMomentum(armyId, degrees(180), riding + 500);
    expect(momentumStacks(armyId, riding + 500)).toBe(0);
    expect(momentumStacks(armyId, riding + 6_500)).toBe(3);
  });

  it("wheels a slow arc for free", () => {
    const armyId = fullSpeedArmy();
    for (let step = 1; step <= 13; step++)
      steerMomentum(armyId, degrees(step * 7), riding + step * 500);
    expect(momentumStacks(armyId, riding + 6_500)).toBe(10);
  });

  it("charges quick redirects like one hard turn", () => {
    const armyId = fullSpeedArmy();
    for (let step = 1; step <= 3; step++)
      steerMomentum(armyId, degrees(step * 30), riding + step * 100);
    const stacks = momentumStacks(armyId, riding + 300);
    expect(stacks).toBeGreaterThanOrEqual(5);
    expect(stacks).toBeLessThan(10);
  });

  it("drops the stacks on a halt and rebuilds once moving again", () => {
    const armyId = fullSpeedArmy();
    steerMomentum(armyId, null, riding + 500);
    expect(momentumStacks(armyId, riding + 500)).toBe(10);
    steerMomentum(armyId, null, riding + 2_500);
    expect(momentumStacks(armyId, riding + 2_500)).toBe(0);
    expect(momentumLossReason(armyId)).toBe("halt");

    expect(steerMomentum(armyId, degrees(180), riding + 10_000)).not.toBeNull();
    expect(momentumStacks(armyId, riding + 16_000)).toBe(3);
  });

  it("freezes the stacks through a short stop", () => {
    const armyId = hammerArmy();
    steerMomentum(armyId, 0, start + 7_000);
    steerMomentum(armyId, null, start + 7_000);
    expect(momentumStacks(armyId, start + 8_500)).toBe(3);

    expect(steerMomentum(armyId, 0, start + 8_500)).not.toBeNull();
    expect(momentumStacks(armyId, start + 8_500)).toBe(3);
    expect(momentumStacks(armyId, start + 9_500)).toBe(4);
  });

  it("leaves an army in melee to the melee rule", () => {
    const armyId = fullSpeedArmy();
    setArmyInMelee(armyId, true);
    expect(steerMomentum(armyId, null, riding + 500)).toBeNull();
    setArmyInMelee(armyId, false);
    expect(momentumStacks(armyId, riding + 500)).toBe(10);
  });
});

describe("timed speed", () => {
  it("adds to momentum until it expires", () => {
    const armyId = hammerArmy();
    addTimedSpeed(armyId, 30, start + 13_000, "charge");
    expect(combatSpeedMultiplier(armyId, start + 10_000)).toBe(1.4);
    expect(combatSpeedMultiplier(armyId, start + 13_000)).toBe(1.12);
  });

  it("refreshes a source instead of stacking it", () => {
    const armyId = `speed_army_${++armySeq}`;
    addTimedSpeed(armyId, 30, start + 3_000, "charge");
    addTimedSpeed(armyId, 30, start + 5_000, "charge");
    expect(combatSpeedMultiplier(armyId, start + 4_000)).toBe(1.3);
    expect(pacedArmyIds()).toContain(armyId);
    clearTimedSpeed(armyId);
    expect(combatSpeedMultiplier(armyId, start + 4_000)).toBe(1);
  });

  it("multiplies with the melee slow for movement only", () => {
    const armyId = `speed_army_${++armySeq}`;
    setArmyInMelee(armyId, true);
    addTimedSpeed(armyId, 30, start + 3_000, "charge");
    expect(combatSpeedMultiplier(armyId, start)).toBe(1.105);
    expect(speedBonusPercent(armyId, start)).toBe(30);
    setArmyInMelee(armyId, false);
  });
});

describe("samePace", () => {
  it("treats a float4 round trip as the same pace", () => {
    expect(samePace(Math.fround(1.105), 1.105)).toBe(true);
    expect(samePace(1.1, 1.12)).toBe(false);
  });
});
