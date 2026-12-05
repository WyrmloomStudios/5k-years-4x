import { db } from "../db/index.js";
import { MarchService } from "../services/march.service.js";
import { marches } from "../db/schema.js";
import { inArray } from "drizzle-orm";
import {
  handleGatherComplete,
  handleMarchArrival,
  handleMarchReturn,
} from "../jobs/march.job.js";

const RETRY_DELAY_MS = 10_000;
const BOOT_REFIT_BATCH = 8;

const scheduledArrivals = new Map<string, NodeJS.Timeout>();
const scheduledReturns = new Map<string, NodeJS.Timeout>();
const scheduledGathers = new Map<string, NodeJS.Timeout>();

export function scheduleMarchArrival(marchId: string, arrivesAt: Date) {
  const existing = scheduledArrivals.get(marchId);
  if (existing) clearTimeout(existing);

  const delay = Math.max(arrivesAt.getTime() - Date.now(), 0);

  const timeout = setTimeout(async () => {
    scheduledArrivals.delete(marchId);
    try {
      await handleMarchArrival(marchId);
    } catch (err) {
      console.error(
        `[MarchScheduler] arrival handler failed (${marchId}):`,
        err,
      );
      scheduleMarchArrival(marchId, new Date(Date.now() + RETRY_DELAY_MS));
    }
  }, delay);

  scheduledArrivals.set(marchId, timeout);
}

export function scheduleMarchReturn(marchId: string, returnsAt: Date) {
  const existing = scheduledReturns.get(marchId);
  if (existing) clearTimeout(existing);

  const delay = Math.max(returnsAt.getTime() - Date.now(), 0);

  const timeout = setTimeout(async () => {
    scheduledReturns.delete(marchId);
    try {
      await handleMarchReturn(marchId);
    } catch (err) {
      console.error(
        `[MarchScheduler] return handler failed (${marchId}):`,
        err,
      );
      scheduleMarchReturn(marchId, new Date(Date.now() + RETRY_DELAY_MS));
    }
  }, delay);

  scheduledReturns.set(marchId, timeout);
}

export function scheduleGatherComplete(marchId: string, endsAt: Date) {
  const existing = scheduledGathers.get(marchId);
  if (existing) clearTimeout(existing);

  const delay = Math.max(endsAt.getTime() - Date.now(), 0);

  const timeout = setTimeout(async () => {
    scheduledGathers.delete(marchId);
    try {
      await handleGatherComplete(marchId);
    } catch (err) {
      console.error(
        `[MarchScheduler] gather handler failed (${marchId}):`,
        err,
      );
      scheduleGatherComplete(marchId, new Date(Date.now() + RETRY_DELAY_MS));
    }
  }, delay);

  scheduledGathers.set(marchId, timeout);
}

export function cancelMarchSchedule(marchId: string) {
  const arrival = scheduledArrivals.get(marchId);
  if (arrival) {
    clearTimeout(arrival);
    scheduledArrivals.delete(marchId);
  }

  const returning = scheduledReturns.get(marchId);
  if (returning) {
    clearTimeout(returning);
    scheduledReturns.delete(marchId);
  }

  const gathering = scheduledGathers.get(marchId);
  if (gathering) {
    clearTimeout(gathering);
    scheduledGathers.delete(marchId);
  }
}

export async function rescheduleAllPendingMarches() {
  const active = await db
    .select()
    .from(marches)
    .where(
      inArray(marches.status, ["marching", "returning", "broken", "gathering"]),
    );

  console.log(`[MarchScheduler] Rescheduling ${active.length} active marches`);
  const gatherers: string[] = [];

  for (const march of active) {
    if (march.status === "marching") {
      scheduleMarchArrival(march.id, new Date(march.arrivesAt));
    }
    if (march.status === "gathering") gatherers.push(march.id);
    if (
      (march.status === "returning" || march.status === "broken") &&
      march.returnsAt
    ) {
      scheduleMarchReturn(march.id, new Date(march.returnsAt));
    }
  }
  const marchService = new MarchService(db);
  for (let start = 0; start < gatherers.length; start += BOOT_REFIT_BATCH) {
    await Promise.all(
      gatherers
        .slice(start, start + BOOT_REFIT_BATCH)
        .map((marchId) => marchService.refitGathering(marchId)),
    );
  }
}
