import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_TIMER_DELAY_MS,
  TimedJobScheduler,
} from "./timed-job.scheduler.js";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TimedJobScheduler", () => {
  it("runs the job once its time comes and forgets it", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new TimedJobScheduler({ label: "Test", run });

    scheduler.schedule("job", new Date(Date.now() + 5_000));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(run).toHaveBeenCalledWith("job");
    expect(scheduler.isScheduled("job")).toBe(false);
  });

  it("retries after a failure instead of dropping the job", async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValue(undefined);
    const scheduler = new TimedJobScheduler({
      label: "Test",
      run,
      retryDelayMs: 1_000,
    });

    scheduler.schedule("job", new Date(Date.now() + 100));
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
    expect(scheduler.isScheduled("job")).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(scheduler.isScheduled("job")).toBe(false);
  });

  it("does not retry a job the run itself rescheduled", async () => {
    let scheduler: TimedJobScheduler;
    const run = vi.fn().mockImplementation(async (jobId: string) => {
      scheduler.schedule(jobId, new Date(Date.now() + 50_000));
      throw new Error("early");
    });
    scheduler = new TimedJobScheduler({
      label: "Test",
      run,
      retryDelayMs: 1_000,
    });

    scheduler.schedule("job", new Date(Date.now() + 100));
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(run).toHaveBeenCalledTimes(1);
    expect(scheduler.isScheduled("job")).toBe(true);
  });

  it("waits out timers longer than Node allows instead of firing at once", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new TimedJobScheduler({ label: "Test", run });

    scheduler.schedule(
      "job",
      new Date(Date.now() + MAX_TIMER_DELAY_MS + 60_000),
    );
    await vi.advanceTimersByTimeAsync(MAX_TIMER_DELAY_MS);
    expect(run).not.toHaveBeenCalled();
    expect(scheduler.isScheduled("job")).toBe(true);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps the earlier time when asked to and cancels cleanly", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const scheduler = new TimedJobScheduler({
      label: "Test",
      run,
      keepEarlier: true,
    });

    scheduler.schedule("job", new Date(Date.now() + 1_000));
    scheduler.schedule("job", new Date(Date.now() + 5_000));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);

    scheduler.schedule("other", new Date(Date.now() + 1_000));
    scheduler.cancel("other");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
