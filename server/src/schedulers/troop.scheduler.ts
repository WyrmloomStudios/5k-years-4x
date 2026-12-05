import { runTroopTrainingJobForQueue } from "../jobs/troop.job.js";
import { TimedJobScheduler } from "./timed-job.scheduler.js";

const trainingScheduler = new TimedJobScheduler({
  label: "TroopScheduler",
  run: runTroopTrainingJobForQueue,
  keepEarlier: true,
});

export function scheduleTrainingCompletion(queueId: string, finishesAt: Date) {
  trainingScheduler.schedule(queueId, finishesAt);
}

export async function rescheduleAllPendingTraining() {
  const { db } = await import("../db/index.js");
  const { trainingQueues } = await import("../db/schema.js");
  const { eq } = await import("drizzle-orm");

  const pending = await db
    .select()
    .from(trainingQueues)
    .where(eq(trainingQueues.isCompleted, false));

  console.log(
    `[TroopScheduler] Rescheduling ${pending.length} pending training queues`,
  );

  for (const queue of pending) {
    scheduleTrainingCompletion(queue.id, new Date(queue.finishesAt));
  }
}
