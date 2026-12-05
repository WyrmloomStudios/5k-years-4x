import { db } from "../db/index.js";
import { reconcileKingdomPowers } from "../services/kingdom-power.js";

export async function runKingdomPowerReconciliationJob(): Promise<void> {
  const { checked, corrected } = await reconcileKingdomPowers(db);

  if (corrected.length === 0) return;

  console.warn(
    `[KingdomPower] Corrected ${corrected.length}/${checked} kingdoms with drifted power — a troop-count-changing path is missing recomputeKingdomPower:`,
  );
  for (const drift of corrected) {
    console.warn(
      `[KingdomPower]   ${drift.kingdomId}: stored ${drift.stored} -> computed ${drift.computed}`,
    );
  }
}
