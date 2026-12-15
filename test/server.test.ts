import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobQueue, type JobProgress } from '../src/server/jobs.ts';
import { startServer, type RunningServer } from '../src/server/server.ts';
import { smallDoc, tmp } from './helpers.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A runner that ticks progress until released or aborted. */
function controllableRunner() {
  const release = new Map<string, () => void>();
  const started: string[] = [];
  const run = (job: { id: string }, signal: AbortSignal, progress: (p: JobProgress) => void) =>
    new Promise<string>((resolve, reject) => {
      started.push(job.id);
      progress({ frame: 1, total: 10 });
      release.set(job.id, () => resolve(`result:${job.id}`));
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
    });
  return { run, release, started };
}

describe('JobQueue', () => {
  it('runs at most `concurrency` jobs and starts queued jobs in FIFO order', async () => {
    const r = controllableRunner();
    const q = new JobQueue<number, string>({ concurrency: 2, run: r.run });
    const [a, b, c] = [q.submit(1), q.submit(2), q.submit(3)];
    expect([a.status, b.status, c.status]).toEqual(['running', 'running', 'queued']);
    expect(q.position(c.id)).toBe(0);
    expect(a.progress).toEqual({ frame: 1, total: 10 });

    r.release.get(a.id)?.();
    await sleep(0);
    expect(a.status).toBe('done');
    expect(a.result).toBe(`result:${a.id}`);
    expect(c.status).toBe('running');
    expect(r.started).toEqual([a.id, b.id, c.id]);
  });

  it('cancels queued jobs without running them and aborts running ones', async () => {
    const r = controllableRunner();
    const q = new JobQueue<number, string>({ concurrency: 1, run: r.run });
    const running = q.submit(1);
    const queued = q.submit(2);

    expect(q.cancel(queued.id)).toBe(true);
    expect(queued.status).toBe('cancelled');

    expect(q.cancel(running.id)).toBe(true);
    await sleep(0);
    expect(running.status).toBe('cancelled');
    expect(running.controller.signal.aborted).toBe(true);
    expect(r.started).toEqual([running.id]);

    expect(q.cancel(running.id)).toBe(false); // already finished
    expect(q.cancel('nope')).toBe(false);
  });

  it('records failures and keeps going', async () => {
    let n = 0;
    const q = new JobQueue<number, number>({
      concurrency: 1,
      run: async (job) => {
        n++;
        if (job.payload === 1) throw new Error('bad scene');
        return job.payload * 2;
      },
    });
    const bad = q.submit(1);
    const good = q.submit(21);
    await q.idle();
    expect(bad).toMatchObject({ status: 'failed', error: 'bad scene' });
    expect(good).toMatchObject({ status: 'done', result: 42 });
    expect(n).toBe(2);
  });

  it('evicts the oldest finished jobs beyond the retention limit', async () => {
    const evicted: number[] = [];
    const q = new JobQueue<number, number>({ concurrency: 1, retain: 2, run: async (j) => j.payload, onEvict: (j) => evicted.push(j.payload) });
    for (const i of [1, 2, 3, 4]) q.submit(i);
    await q.idle();
    expect(evicted).toEqual([1, 2]);
    expect(q.list().map((j) => j.payload)).toEqual([3, 4]);
  });
});

describe('HTTP render service', () => {
  let server: RunningServer;
  const jobsDir = tmp('overscan-jobs-');
  beforeAll(async () => {
    server = await startServer({
      port: 0,
      workers: 2,
      jobsDir,
      cacheDir: null,
      assetRoot: new URL('../examples/', import.meta.url).pathname,
    });
  });
  afterAll(async () => {
    await server.close();
    rmSync(jobsDir, { recursive: true, force: true });
  });

  const api = (path: string, init?: RequestInit) => fetch(server.url + path, init);
  const post = (body: unknown) =>
    api('/render', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function waitFor(id: string, statuses: string[]) {
    for (let i = 0; i < 300; i++) {
      const job = (await (await api(`/jobs/${id}`)).json()) as { status: string };
      if (statuses.includes(job.status)) return job;
      await sleep(20);
    }
    throw new Error(`job ${id} never reached ${statuses.join('/')}`);
  }

  it('renders a submitted scene and serves the MP4', async () => {
    const res = await post(smallDoc());
    expect(res.status).toBe(202);
    const job = (await res.json()) as { id: string; links: { self: string } };
    expect(res.headers.get('location')).toBe(`/jobs/${job.id}`);

    const done = (await waitFor(job.id, ['done', 'failed'])) as { status: string; progress: { percent: number }; links: { output?: string } };
    expect(done.status).toBe('done');
    expect(done.progress.percent).toBe(100);

    const out = await api(done.links.output ?? '');
    expect(out.status).toBe(200);
    expect(out.headers.get('content-type')).toBe('video/mp4');
    const bytes = Buffer.from(await out.arrayBuffer());
    expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
  });

  it('rejects invalid scenes with JSON-path issues', async () => {
    const res = await post({ scenes: [{ type: 'caption', duration: 0, text: 'x' }] });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: { path: string }[] };
    expect(body.details.map((d) => d.path)).toContain('scenes[0].duration');
  });

  it('rejects image paths that escape the asset directory', async () => {
    const res = await post({ scenes: [{ type: 'image', duration: 1, src: '../package.json' }] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/outside the allowed asset directory/);
  });

  it('rejects data paths that escape it, and charts that disagree with their data', async () => {
    const chart = (data: string, time: string) => ({ scenes: [{ type: 'chart', duration: 1, data, camera: [{ at: 0, time, span: 10 }] }] });
    const outside = await post(chart('../package.json', '2024'));
    expect(outside.status).toBe(400);
    expect(((await outside.json()) as { error: string }).error).toMatch(/outside the allowed asset directory/);
    const wrong = await post(chart('data/blackout-2021.csv', '2024'));
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { details: { path: string }[] }).details[0]?.path).toBe('scenes[0].camera[0].time');
  });

  it('cancels a running job via DELETE', async () => {
    const res = await post({ fps: 30, scenes: [{ type: 'caption', duration: 20, text: 'long job' }] });
    const { id } = (await res.json()) as { id: string };
    await waitFor(id, ['running']);
    const del = await api(`/jobs/${id}`, { method: 'DELETE' });
    expect(del.status).toBe(202);
    const job = await waitFor(id, ['cancelled', 'done', 'failed']);
    expect(job.status).toBe('cancelled');
    expect((await api(`/jobs/${id}/output`)).status).toBe(409);
    expect((await api(`/jobs/${id}`, { method: 'DELETE' })).status).toBe(409);
  });

  it('404s unknown jobs and routes', async () => {
    expect((await api('/jobs/does-not-exist')).status).toBe(404);
    expect((await api('/nope')).status).toBe(404);
    expect((await api('/healthz')).status).toBe(200);
  });
});
