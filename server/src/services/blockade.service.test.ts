import { describe, expect, it } from "vitest";
import {
  applyMarchCharge,
  blockadeStopsCharge,
  clearMarchCharge,
  hasActiveCharge,
  segmentCircleEntry,
} from "./blockade.service.js";

describe("segmentCircleEntry", () => {
  it("finds the entry point of a segment crossing the circle", () => {
    const entry = segmentCircleEntry(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 0 },
      2,
    );
    expect(entry).toEqual({ x: 3, y: 0 });
  });

  it("finds the entry point when the segment ends inside the circle", () => {
    const entry = segmentCircleEntry(
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 5, y: 0 },
      2,
    );
    expect(entry).toEqual({ x: 3, y: 0 });
  });

  it("returns the start when it is already inside the circle", () => {
    const entry = segmentCircleEntry(
      { x: 4.5, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 0 },
      2,
    );
    expect(entry).toEqual({ x: 4.5, y: 0 });
  });

  it("misses a circle beyond the segment's reach", () => {
    expect(
      segmentCircleEntry({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }, 2),
    ).toBeNull();
  });

  it("misses a circle off to the side", () => {
    expect(
      segmentCircleEntry({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }, 2),
    ).toBeNull();
  });

  it("returns null for a zero-length segment outside the circle", () => {
    expect(
      segmentCircleEntry({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }, 2),
    ).toBeNull();
  });
});

describe("blockadeStopsCharge", () => {
  it("an infantry wall cannot stop a cavalry charge", () => {
    expect(
      blockadeStopsCharge(
        [{ type: "infantry", count: 10_000 }],
        [{ type: "cavalry", count: 5_000 }],
      ),
    ).toBe(false);
  });

  it("an archer wall cannot stop a cavalry charge", () => {
    expect(
      blockadeStopsCharge(
        [{ type: "archer", count: 10_000 }],
        [{ type: "cavalry", count: 5_000 }],
      ),
    ).toBe(false);
  });

  it("a spear wall stops a cavalry charge", () => {
    expect(
      blockadeStopsCharge(
        [{ type: "spearmen", count: 10_000 }],
        [{ type: "cavalry", count: 5_000 }],
      ),
    ).toBe(true);
  });

  it("a token spearman inside an archer wall does not count", () => {
    expect(
      blockadeStopsCharge(
        [
          { type: "archer", count: 9_000 },
          { type: "spearmen", count: 1_000 },
        ],
        [{ type: "cavalry", count: 5_000 }],
      ),
    ).toBe(false);
  });

  it("a wall passing the share threshold stops the charge", () => {
    expect(
      blockadeStopsCharge(
        [
          { type: "infantry", count: 7_000 },
          { type: "spearmen", count: 3_000 },
        ],
        [{ type: "cavalry", count: 5_000 }],
      ),
    ).toBe(true);
  });

  it("judges a mixed charger by its dominant type", () => {
    expect(
      blockadeStopsCharge(
        [{ type: "spearmen", count: 10_000 }],
        [
          { type: "cavalry", count: 6_000 },
          { type: "infantry", count: 4_000 },
        ],
      ),
    ).toBe(true);
    expect(
      blockadeStopsCharge(
        [{ type: "spearmen", count: 10_000 }],
        [
          { type: "cavalry", count: 4_000 },
          { type: "infantry", count: 6_000 },
        ],
      ),
    ).toBe(false);
  });
});

describe("charge state", () => {
  it("tracks and expires charges", () => {
    const marchId = "march_charge_test";
    const now = Date.now();

    expect(hasActiveCharge(marchId, now)).toBe(false);
    applyMarchCharge(marchId, 5);
    expect(hasActiveCharge(marchId, now)).toBe(true);
    expect(hasActiveCharge(marchId, now + 6_000)).toBe(false);
    expect(hasActiveCharge(marchId, now)).toBe(false);
  });

  it("clearMarchCharge removes an active charge", () => {
    const marchId = "march_charge_clear";
    applyMarchCharge(marchId, 60);
    clearMarchCharge(marchId);
    expect(hasActiveCharge(marchId, Date.now())).toBe(false);
  });
});
