import { describe, expect, it } from "vitest";
import {
  materialItemKey,
  materialRolls,
  mergeMaterials,
  rollMaterialGrade,
  rollMaterials,
} from "./material.config.js";
import { TIER_GRADE_WEIGHTS } from "./resource-node.config.js";

function sequence(...values: number[]): () => number {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
}

describe("materialRolls", () => {
  it("pays one roll per 2,500 gathered, counted across the whole trip", () => {
    expect(materialRolls(0, 10_000)).toBe(4);
    expect(materialRolls(0, 2_499)).toBe(0);
    expect(materialRolls(2_000, 3_000)).toBe(1);
    expect(materialRolls(2_600, 4_900)).toBe(0);
    expect(materialRolls(5_000, 4_000)).toBe(0);
  });
});

describe("rollMaterialGrade", () => {
  it("follows the node tier's grade weights", () => {
    const weights = TIER_GRADE_WEIGHTS[3];
    const total =
      weights.salvaged +
      weights.serviceable +
      weights.quality +
      weights.superior;
    const justInsideServiceable = (weights.salvaged + 0.5) / total;
    expect(rollMaterialGrade(3, 0, sequence(0, 1))).toBe("salvaged");
    expect(rollMaterialGrade(3, 0, sequence(justInsideServiceable, 1))).toBe(
      "serviceable",
    );
    expect(rollMaterialGrade(3, 0, sequence(0.999, 1))).toBe("superior");
  });

  it("bumps one grade when the commander's upgrade chance lands", () => {
    expect(rollMaterialGrade(1, 20, sequence(0, 0.19))).toBe("serviceable");
    expect(rollMaterialGrade(1, 20, sequence(0, 0.21))).toBe("salvaged");
  });

  it("never gathers Flawless, even with a bump on Superior", () => {
    expect(rollMaterialGrade(6, 100, sequence(0.999, 0))).toBe("superior");
    for (let draw = 0; draw < 1; draw += 0.01) {
      expect(rollMaterialGrade(6, 0, sequence(draw, 1))).not.toBe("flawless");
    }
  });
});

describe("rollMaterials", () => {
  it("stacks rolls into item keys for the node's material line", () => {
    const drops = rollMaterials("quarry", 1, 3, 0, sequence(0, 1, 0, 1, 0, 1));
    expect(drops).toEqual({ [materialItemKey("quarry", "salvaged")]: 3 });
    expect(materialItemKey("gold_deposit", "superior")).toBe(
      "gold_dust_superior",
    );
  });

  it("merges into an existing cargo without losing either side", () => {
    expect(
      mergeMaterials(
        { hide_salvaged: 2 },
        { hide_salvaged: 1, hide_quality: 1 },
      ),
    ).toEqual({
      hide_salvaged: 3,
      hide_quality: 1,
    });
  });
});
