import { describe, expect, it } from 'vitest';
import { chunkRange, orderedMap } from '../src/render/ordered.ts';
import { PoolClosedError, WorkerPool } from '../src/render/pool.ts';
import type { EchoTask } from './fixtures/echo-worker.ts';

const WORKER = new URL('./fixtures/echo-worker.ts', import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Deterministic pseudo-random delays so failures are reproducible. */
const delays = (n: number, max: number) => Array.from({ length: n }, (_, i) => ((i * 7919) % 13) * (max / 13));

describe('orderedMap', () => {
  it('yields results in input order even when tasks finish out of order', async () => {
    const items = delays(30, 20);
    const finished: number[] = [];
    const out: number[] = [];
    for await (const v of orderedMap(items, 6, async (d, i) => {
      await sleep(d);
      finished.push(i);
      return i;
    })) {
      out.push(v);
    }
    expect(out).toEqual(items.map((_, i) => i));
    // Sanity check that the test actually exercised reordering.
    expect(finished).not.toEqual(out);
  });

  it('never has more than `window` tasks outstanding, counting unconsumed results', async () => {
    let outstanding = 0;
    let peak = 0;
    const gen = orderedMap(delays(40, 5), 4, async (d, i) => {
      outstanding++;
      peak = Math.max(peak, outstanding);
      await sleep(d);
      return i;
    });
    for await (const _ of gen) {
      outstanding--; // a result leaves the window only when consumed
      await sleep(2); // slow consumer, like ffmpeg applying backpressure
    }
    expect(peak).toBeLessThanOrEqual(4);
  });

  it('propagates the first failure in order and stops', async () => {
    const seen: number[] = [];
    const run = async () => {
      for await (const v of orderedMap([0, 1, 2, 3], 4, async (i) => {
        await sleep(i === 3 ? 0 : 5);
        if (i === 2) throw new Error('boom at 2');
        return i;
      })) {
        seen.push(v);
      }
    };
    await expect(run()).rejects.toThrow('boom at 2');
    expect(seen).toEqual([0, 1]);
  });

  it('stops when aborted', async () => {
    const ac = new AbortController();
    const out: number[] = [];
    const run = async () => {
      for await (const v of orderedMap([1, 2, 3, 4, 5], 2, async (i) => i, ac.signal)) {
        out.push(v);
        if (v === 2) ac.abort(new Error('stop'));
      }
    };
    await expect(run()).rejects.toThrow('stop');
    expect(out).toEqual([1, 2]);
  });
});

describe('chunkRange', () => {
  it('splits a frame range into contiguous chunks covering every frame once', () => {
    expect(chunkRange(10, 4)).toEqual([
      { start: 0, end: 4 },
      { start: 4, end: 8 },
      { start: 8, end: 10 },
    ]);
    expect(chunkRange(0, 4)).toEqual([]);
    expect(() => chunkRange(5, 0)).toThrow(RangeError);
  });
});

describe('WorkerPool', () => {
  it('runs tasks across threads and reassembles them in order', async () => {
    const pool = new WorkerPool<EchoTask, { i: number; thread: number }>(WORKER, 4);
    try {
      const tasks = delays(48, 15).map((delay, i) => ({ i, delay }));
      const out: { i: number; thread: number }[] = [];
      for await (const r of orderedMap(tasks, 8, (t) => pool.run(t))) out.push(r);
      expect(out.map((r) => r.i)).toEqual(tasks.map((t) => t.i));
      expect(new Set(out.map((r) => r.thread)).size).toBe(4);
    } finally {
      await pool.close();
    }
  });

  it('rejects only the failing task', async () => {
    const pool = new WorkerPool<EchoTask, { i: number }>(WORKER, 2);
    try {
      const results = await Promise.allSettled([
        pool.run({ i: 0, delay: 1 }),
        pool.run({ i: 1, delay: 1, fail: true }),
        pool.run({ i: 2, delay: 1 }),
      ]);
      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
      expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(Error);
    } finally {
      await pool.close();
    }
  });

  it('replaces a crashed worker and keeps serving', async () => {
    const pool = new WorkerPool<EchoTask, { i: number }>(WORKER, 1);
    try {
      await expect(pool.run({ i: 0, delay: 0, crash: true })).rejects.toThrow(/exited with code 3/);
      await expect(pool.run({ i: 1, delay: 0 })).resolves.toMatchObject({ i: 1 });
    } finally {
      await pool.close();
    }
  });

  it('rejects queued work on close', async () => {
    const pool = new WorkerPool<EchoTask, { i: number }>(WORKER, 1);
    const running = pool.run({ i: 0, delay: 200 }).catch((e: unknown) => e);
    const queued = pool.run({ i: 1, delay: 0 }).catch((e: unknown) => e);
    await pool.close();
    expect(await running).toBeInstanceOf(PoolClosedError);
    expect(await queued).toBeInstanceOf(PoolClosedError);
    await expect(pool.run({ i: 2, delay: 0 })).rejects.toBeInstanceOf(PoolClosedError);
  });
});
