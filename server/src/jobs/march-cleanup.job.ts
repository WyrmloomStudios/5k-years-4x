import { and, eq, lt } from "drizzle-orm";
import { db } from "../db/index.js";
import { marches } from "../db/schema.js";

const ARRIVED_RETENTION_MS = 24 * 60 * 60 * 1000;

let running = false;

export async function runMarchCleanupJob() {
  if (running) return;
  running = true;
  try {
    const cutoff = new Date(Date.now() - ARRIVED_RETENTION_MS);
    const deleted = await db
      .delete(marches)
      .where(and(eq(marches.status, "arrived"), lt(marches.createdAt, cutoff)))
      .returning({ id: marches.id });

    if (deleted.length > 0) {
      console.log(`[MarchCleanup] Purged ${deleted.length} arrived marches`);
    }
  } finally {
    running = false;
  }
}
