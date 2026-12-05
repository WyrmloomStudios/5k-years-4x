export interface TimedJobSchedulerOptions {
  label: string;
  run: (jobId: string) => Promise<void>;
  keepEarlier?: boolean;
  retryDelayMs?: number;
}

export const MAX_TIMER_DELAY_MS = 2_147_483_647;
export const DEFAULT_RETRY_DELAY_MS = 10_000;

export class TimedJobScheduler {
  private readonly scheduled = new Map<
    string,
    { timeout: NodeJS.Timeout; finishesAt: number }
  >();

  constructor(private readonly options: TimedJobSchedulerOptions) {}

  schedule(jobId: string, finishesAt: Date): void {
    const existing = this.scheduled.get(jobId);
    if (
      existing &&
      this.options.keepEarlier &&
      existing.finishesAt <= finishesAt.getTime()
    )
      return;
    if (existing) clearTimeout(existing.timeout);

    const delay = Math.min(
      MAX_TIMER_DELAY_MS,
      Math.max(finishesAt.getTime() - Date.now(), 0),
    );
    const timeout = setTimeout(async () => {
      this.scheduled.delete(jobId);
      if (finishesAt.getTime() > Date.now()) {
        this.schedule(jobId, finishesAt);
        return;
      }
      try {
        await this.options.run(jobId);
      } catch (error) {
        console.error(`[${this.options.label}] Job ${jobId} failed`, error);
        const retryAt = new Date(
          Date.now() + (this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS),
        );
        if (!this.scheduled.has(jobId)) this.schedule(jobId, retryAt);
      }
    }, delay);
    this.scheduled.set(jobId, { timeout, finishesAt: finishesAt.getTime() });
  }

  cancel(jobId: string): void {
    const existing = this.scheduled.get(jobId);
    if (!existing) return;
    clearTimeout(existing.timeout);
    this.scheduled.delete(jobId);
  }

  isScheduled(jobId: string): boolean {
    return this.scheduled.has(jobId);
  }
}
