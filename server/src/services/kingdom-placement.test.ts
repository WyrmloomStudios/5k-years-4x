import { describe, expect, it } from "vitest";
import { createKingdom, testDb } from "../test/db.js";
import { KINGDOM_MIN_SPACING } from "../config/kingdom.config.js";
import { findKingdomSpotNear } from "./kingdom-placement.js";

function offDiagonalSpot(): { x: number; y: number } {
  const x = 100 + Math.floor(Math.random() * 300);
  return { x, y: x + 300 + Math.floor(Math.random() * 100) };
}

describe("kingdom placement", () => {
  it("keeps a new castle clear of an existing one", async () => {
    const taken = offDiagonalSpot();
    await createKingdom(undefined, { mapX: taken.x, mapY: taken.y });

    const spot = await findKingdomSpotNear(testDb, taken, 20);

    expect(spot).not.toBeNull();
    expect(
      Math.hypot(spot!.x - taken.x, spot!.y - taken.y),
    ).toBeGreaterThanOrEqual(KINGDOM_MIN_SPACING);
  });

  it("does not count the castle being moved as in its own way", async () => {
    const taken = offDiagonalSpot();
    const castle = await createKingdom(undefined, {
      mapX: taken.x,
      mapY: taken.y,
    });

    const spot = await findKingdomSpotNear(testDb, taken, 20, castle.id);

    expect(spot).toEqual(taken);
  });
});
