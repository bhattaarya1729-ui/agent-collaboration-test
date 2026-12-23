/**
 * Background job abstraction (Stage 5).
 *
 * Production target is BullMQ + Redis (queue/cache split per research),
 * but this environment has no Redis/Docker, so the implemented driver is
 * an in-process scheduler: setInterval-based, SINGLE-INSTANCE ONLY (run
 * exactly one API instance with JOBS_ENABLED=true, or jobs double-run —
 * the job functions themselves are idempotent, so double-runs are safe
 * but wasteful). The BullMQ driver is a documented stub: selecting
 * JOB_DRIVER=bullmq refuses to boot rather than pretending jobs run.
 *
 * Swap path: implement JobQueue over BullMQ (repeatable jobs / Job
 * Schedulers), keep the same job functions in jobs.ts, flip JOB_DRIVER.
 */
export type JobFn = () => Promise<unknown>;

export interface JobQueue {
  schedule(name: string, intervalMs: number, fn: JobFn): void;
  start(): void;
  stop(): void;
  /** Runs one scheduled job immediately (tests / manual trigger). */
  runNow(name: string): Promise<unknown>;
}

export class InProcessScheduler implements JobQueue {
  private jobs = new Map<string, { intervalMs: number; fn: JobFn; timer?: NodeJS.Timeout | undefined; running: boolean }>();

  schedule(name: string, intervalMs: number, fn: JobFn): void {
    this.jobs.set(name, { intervalMs, fn, running: false });
  }

  start(): void {
    for (const [name, job] of this.jobs) {
      if (job.timer) continue;
      job.timer = setInterval(() => {
        void this.tick(name);
      }, job.intervalMs);
      job.timer.unref();
    }
  }

  stop(): void {
    for (const job of this.jobs.values()) {
      if (job.timer) clearInterval(job.timer);
      job.timer = undefined;
    }
  }

  private async tick(name: string): Promise<void> {
    const job = this.jobs.get(name);
    if (!job || job.running) return; // never overlap a job with itself
    job.running = true;
    try {
      await job.fn();
    } catch (err) {
      console.error(`[jobs] ${name} failed:`, err);
    } finally {
      job.running = false;
    }
  }

  async runNow(name: string): Promise<unknown> {
    const job = this.jobs.get(name);
    if (!job) throw new Error(`unknown job: ${name}`);
    return job.fn();
  }
}

/**
 * BullMQ/Redis driver — NOT implemented (no Redis in this environment).
 * Exists so the swap point is explicit; config refuses JOB_DRIVER=bullmq.
 */
export class BullMqJobQueue implements JobQueue {
  schedule(): void {
    throw new Error('BullMQ job driver is not implemented yet (requires Redis).');
  }
  start(): void {
    throw new Error('BullMQ job driver is not implemented yet (requires Redis).');
  }
  stop(): void {}
  async runNow(): Promise<unknown> {
    throw new Error('BullMQ job driver is not implemented yet (requires Redis).');
  }
}
