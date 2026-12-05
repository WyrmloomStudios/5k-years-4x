import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../jobs/march.job.js", () => ({
  handleMarchArrival: vi.fn(),
  handleMarchReturn: vi.fn(),
  handleGatherComplete: vi.fn(),
}));
vi.mock("../services/march.service.js", () => ({
  MarchService: class {
    refitGathering = vi.fn();
  },
}));

import { handleGatherComplete, handleMarchReturn } from "../jobs/march.job.js";
import {
  cancelMarchSchedule,
  scheduleGatherComplete,
  scheduleMarchReturn,
} from "./march.scheduler.js";

describe("march timers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cancelMarchSchedule("march-1");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("re-arms a gather completion that failed", async () => {
    vi.mocked(handleGatherComplete)
      .mockRejectedValueOnce(new Error("MARCH_CONTENDED"))
      .mockResolvedValueOnce(undefined);

    scheduleGatherComplete("march-1", new Date(Date.now() + 1_000));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(handleGatherComplete).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(handleGatherComplete).toHaveBeenCalledTimes(2);
  });

  it("re-arms a return that failed", async () => {
    vi.mocked(handleMarchReturn)
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValueOnce(undefined);

    scheduleMarchReturn("march-1", new Date(Date.now() + 500));
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(handleMarchReturn).toHaveBeenCalledTimes(2);
  });
});
