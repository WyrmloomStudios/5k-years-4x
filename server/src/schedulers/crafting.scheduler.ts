import { TimedJobScheduler } from "./timed-job.scheduler.js";

const craftingScheduler = new TimedJobScheduler({
  label: "CraftingScheduler",
  run: async (jobId) => {
    const { db } = await import("../db/index.js");
    const { CraftingService } = await import("../services/crafting.service.js");
    await new CraftingService(db).completeJob(jobId);
  },
});

export function scheduleCraftingCompletion(jobId: string, finishesAt: Date) {
  craftingScheduler.schedule(jobId, finishesAt);
}

export function cancelCraftingCompletion(jobId: string) {
  craftingScheduler.cancel(jobId);
}

export async function rescheduleAllPendingCrafting() {
  const { db } = await import("../db/index.js");
  const { craftingJobs } = await import("../db/schema.js");
  const pending = await db
    .select({ id: craftingJobs.id, finishesAt: craftingJobs.finishesAt })
    .from(craftingJobs);
  console.log(
    `[CraftingScheduler] Rescheduling ${pending.length} crafting jobs`,
  );
  for (const job of pending) scheduleCraftingCompletion(job.id, job.finishesAt);
}
