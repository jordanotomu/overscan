import { Worker, parentPort, type Transferable } from 'node:worker_threads';

interface Envelope<T> {
  id: number;
  payload: T;
}

type Reply<R> = { id: number; ok: true; result: R } | { id: number; ok: false; error: { message: string; stack?: string } };

interface Task<Req, Res> {
  id: number;
  payload: Req;
  transfer: Transferable[];
  resolve: (r: Res) => void;
  reject: (e: Error) => void;
}

interface Slot<Req, Res> {
  worker: Worker;
  task?: Task<Req, Res>;
}

export class PoolClosedError extends Error {
  override name = 'PoolClosedError';
}

/**
 * Fixed-size pool of worker threads with a FIFO task queue. Each worker runs
 * one task at a time. A worker that crashes fails only its current task and
 * is replaced, so the pool keeps its size.
 */
export class WorkerPool<Req, Res> {
  readonly size: number;
  private readonly file: URL;
  private readonly workerData: unknown;
  private readonly slots: Slot<Req, Res>[] = [];
  private readonly queue: Task<Req, Res>[] = [];
  private nextId = 0;
  private closed = false;

  constructor(file: URL, size: number, workerData?: unknown) {
    if (!Number.isInteger(size) || size < 1) throw new RangeError('pool size must be a positive integer');
    this.file = file;
    this.size = size;
    this.workerData = workerData;
    for (let i = 0; i < size; i++) this.slots.push(this.spawn());
  }

  private spawn(): Slot<Req, Res> {
    const worker = new Worker(this.file, { workerData: this.workerData });
    const slot: Slot<Req, Res> = { worker };
    worker.on('message', (msg: Reply<Res>) => {
      const task = slot.task;
      if (task?.id !== msg.id) return;
      slot.task = undefined;
      if (msg.ok) task.resolve(msg.result);
      else task.reject(Object.assign(new Error(msg.error.message), { stack: msg.error.stack }));
      this.pump();
    });
    const fail = (err: Error) => {
      const task = slot.task;
      slot.task = undefined;
      if (this.closed) return;
      task?.reject(err);
      // Replace the dead worker in place and keep draining the queue.
      const idx = this.slots.indexOf(slot);
      if (idx >= 0) this.slots[idx] = this.spawn();
      this.pump();
    };
    worker.on('error', fail);
    worker.on('exit', (code) => {
      if (!this.closed && code !== 0) fail(new Error(`worker exited with code ${code}`));
    });
    return slot;
  }

  /** Queue a task; resolves with the worker's result. */
  run(payload: Req, transfer: Transferable[] = []): Promise<Res> {
    if (this.closed) return Promise.reject(new PoolClosedError('pool is closed'));
    return new Promise<Res>((resolve, reject) => {
      this.queue.push({ id: this.nextId++, payload, transfer, resolve, reject });
      this.pump();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.task) continue;
      const task = this.queue.shift();
      if (!task) return;
      slot.task = task;
      const env: Envelope<Req> = { id: task.id, payload: task.payload };
      slot.worker.postMessage(env, task.transfer);
    }
  }

  /** Terminate all workers. Pending and queued tasks reject with PoolClosedError. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const err = new PoolClosedError('pool closed');
    for (const task of this.queue.splice(0)) task.reject(err);
    for (const slot of this.slots) slot.task?.reject(err);
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
  }
}

/**
 * Worker-side counterpart of WorkerPool. Call once from a worker module.
 * The handler may call `transfer(buf)` to move ArrayBuffers in the reply
 * instead of copying them.
 */
// Req only types the handler's payload; that's the point of the parameter.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function serveWorker<Req, Res>(
  handler: (payload: Req, transfer: (t: Transferable) => void) => Res | Promise<Res>,
): void {
  const port = parentPort;
  if (!port) throw new Error('serveWorker() must be called inside a worker thread');
  port.on('message', (msg: Envelope<Req>) => {
    void (async () => {
      const transfers: Transferable[] = [];
      try {
        const result = await handler(msg.payload, (t) => transfers.push(t));
        port.postMessage({ id: msg.id, ok: true, result } satisfies Reply<Res>, transfers);
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        port.postMessage({ id: msg.id, ok: false, error: { message: err.message, stack: err.stack } } satisfies Reply<Res>);
      }
    })();
  });
}
