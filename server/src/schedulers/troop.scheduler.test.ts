import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const completed: string[] = [];
vi.mock("../jobs/troop.job.js", () => ({
  runTroopTrainingJobForQueue: vi.fn(async (queueId: string) => {
    completed.push(queueId);
  }),
}));

import { scheduleTrainingCompletion } from "./troop.scheduler.js";

describe("training completion scheduling", () => {
  beforeEach(() => {
    completed.length = 0;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the earliest deadline when a stale later one arrives", async () => {
    const now = Date.now();
    scheduleTrainingCompletion("queue", new Date(now + 10_000));
    scheduleTrainingCompletion("queue", new Date(now + 5_000));
    scheduleTrainingCompletion("queue", new Date(now + 10_000));

    await vi.advanceTimersByTimeAsync(5_000);
    expect(completed).toEqual(["queue"]);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(completed).toEqual(["queue"]);
  });
});
