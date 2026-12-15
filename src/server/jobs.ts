import { randomUUID } from 'node:crypto';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobProgress {
  frame: number;
  total: number;
}

export interface Job<P, R> {
  id: string;
  status: JobStatus;
  payload: P;
  progress: JobProgress;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  result?: R;
  error?: string;
  controller: AbortController;
}

export type JobRunner<P, R> = (job: Job<P, R>, signal: AbortSignal, progress: (p: JobProgress) => void) => Promise<R>;

export interface JobQueueOptions<P, R> {
  /** Jobs allowed to run at once. */
  concurrency: number;
  run: JobRunner<P, R>;
  /** Finished jobs to remember before evicting the oldest. */
  retain?: number;
  /** Called when a finished job is evicted (e.g. to delete its output file). */
  onEvict?: (job: Job<P, R>) => void;
}

const FINISHED: ReadonlySet<JobStatus> = new Set(['done', 'failed', 'cancelled']);

/**
 * In-memory FIFO job queue with a concurrency limit, progress reporting and
 * cancellation. Cancelling a queued job removes it before it starts;
 * cancelling a running job aborts its AbortSignal.
 */
export class JobQueue<P, R> {
  private readonly jobs = new Map<string, Job<P, R>>();
  private readonly waiting: Job<P, R>[] = [];
  private running = 0;
  private readonly opts: JobQueueOptions<P, R>;

  constructor(opts: JobQueueOptions<P, R>) {
    if (opts.concurrency < 1) throw new RangeError('concurrency must be >= 1');
    this.opts = opts;
  }

  submit(payload: P, id: string = randomUUID()): Job<P, R> {
    if (this.jobs.has(id)) throw new Error(`duplicate job id ${id}`);
    const job: Job<P, R> = {
      id,
      status: 'queued',
      payload,
      progress: { frame: 0, total: 0 },
      createdAt: Date.now(),
      controller: new AbortController(),
    };
    this.jobs.set(job.id, job);
    this.waiting.push(job);
    this.pump();
    return job;
  }

  get(id: string): Job<P, R> | undefined {
    return this.jobs.get(id);
  }

  list(): Job<P, R>[] {
    return [...this.jobs.values()];
  }

  /** Position in the queue (0 = next to start), or -1 if not queued. */
  position(id: string): number {
    return this.waiting.findIndex((j) => j.id === id);
  }

  /** Returns false if the job is unknown or already finished. */
  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job || FINISHED.has(job.status)) return false;
    if (job.status === 'queued') {
      this.waiting.splice(this.waiting.indexOf(job), 1);
      this.finish(job, 'cancelled');
    } else {
      job.controller.abort(new Error('job cancelled'));
    }
    return true;
  }

  /** Resolves when no jobs are queued or running. */
  async idle(): Promise<void> {
    while (this.running > 0 || this.waiting.length > 0) await new Promise((r) => setTimeout(r, 10));
  }

  /** Cancel everything (used on shutdown). */
  cancelAll(): void {
    for (const job of this.jobs.values()) this.cancel(job.id);
  }

  private pump(): void {
    while (this.running < this.opts.concurrency) {
      const job = this.waiting.shift();
      if (!job) return;
      this.start(job);
    }
  }

  private start(job: Job<P, R>): void {
    this.running++;
    job.status = 'running';
    job.startedAt = Date.now();
    const signal = job.controller.signal;
    this.opts
      .run(job, signal, (p) => {
        job.progress = p;
      })
      .then(
        (result) => {
          job.result = result;
          this.finish(job, signal.aborted ? 'cancelled' : 'done');
        },
        (err: unknown) => {
          if (signal.aborted) this.finish(job, 'cancelled');
          else {
            job.error = err instanceof Error ? err.message : String(err);
            this.finish(job, 'failed');
          }
        },
      )
      .finally(() => {
        this.running--;
        this.pump();
      });
  }

  private finish(job: Job<P, R>, status: JobStatus): void {
    job.status = status;
    job.finishedAt = Date.now();
    this.evict();
  }

  private evict(): void {
    const retain = this.opts.retain ?? 100;
    const finished = [...this.jobs.values()].filter((j) => FINISHED.has(j.status));
    for (const job of finished.slice(0, Math.max(0, finished.length - retain))) {
      this.jobs.delete(job.id);
      this.opts.onEvict?.(job);
    }
  }
}
