import { randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AssetError, compileClip, type CompiledClip } from '../compile.ts';
import { renderClip, type RenderStats } from '../render/render.ts';
import { SceneValidationError, validateClip } from '../scene/validate.ts';
import { TimelineError } from '../timeline/timeline.ts';
import { JobQueue, type Job } from './jobs.ts';

export interface ServerOptions {
  port?: number;
  host?: string;
  /** Render jobs allowed to run at once. Each job uses its own worker pool. */
  concurrency?: number;
  /** Worker threads per job. */
  workers?: number;
  /** Image paths in submitted scenes must resolve inside this directory. */
  assetRoot?: string;
  jobsDir?: string;
  cacheDir?: string | null;
  /** Max request body size in bytes. */
  maxBody?: number;
}

export interface RunningServer {
  url: string;
  queue: JobQueue<RenderPayload, RenderStats>;
  close(): Promise<void>;
}

export interface RenderPayload {
  clip: CompiledClip;
  output: string;
}

class HttpError extends Error {
  readonly status: number;
  readonly details: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body, null, 2);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) });
  res.end(json);
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, `request body exceeds ${limit} bytes`);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'request body is not valid JSON');
  }
}

function view(job: Job<RenderPayload, RenderStats>, queue: JobQueue<RenderPayload, RenderStats>) {
  const { frame, total } = job.progress;
  return {
    id: job.id,
    status: job.status,
    progress: { frame, total, percent: total ? Math.round((frame / total) * 1000) / 10 : 0 },
    ...(job.status === 'queued' && { queuePosition: queue.position(job.id) }),
    createdAt: new Date(job.createdAt).toISOString(),
    ...(job.startedAt && { startedAt: new Date(job.startedAt).toISOString() }),
    ...(job.finishedAt && { finishedAt: new Date(job.finishedAt).toISOString() }),
    ...(job.error && { error: job.error }),
    ...(job.result && {
      stats: {
        frames: job.result.frames,
        videoSeconds: job.result.videoSeconds,
        elapsedMs: Math.round(job.result.elapsedMs),
        framesPerSecond: Math.round(job.result.framesPerSecond * 10) / 10,
        cacheHits: job.result.cacheHits,
        cacheMisses: job.result.cacheMisses,
      },
    }),
    links: {
      self: `/jobs/${job.id}`,
      ...(job.status === 'done' && { output: `/jobs/${job.id}/output` }),
    },
  };
}

/**
 * Minimal render service on node:http.
 *   POST   /render            scene JSON -> 202 { id, ... }
 *   GET    /jobs              all known jobs
 *   GET    /jobs/:id          status and progress
 *   GET    /jobs/:id/output   the MP4, once done
 *   DELETE /jobs/:id          cancel a queued or running job
 *   GET    /healthz
 */
export async function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const jobsDir = opts.jobsDir ?? path.join(tmpdir(), `overscan-jobs-${process.pid}`);
  mkdirSync(jobsDir, { recursive: true });
  const maxBody = opts.maxBody ?? 1024 * 1024;
  const assetRoot = opts.assetRoot ?? process.cwd();

  const queue = new JobQueue<RenderPayload, RenderStats>({
    concurrency: opts.concurrency ?? 1,
    run: (job, signal, progress) =>
      renderClip(job.payload.clip, {
        output: job.payload.output,
        cacheDir: opts.cacheDir ?? null,
        signal,
        onProgress: (p) => progress({ frame: p.frame, total: p.total }),
        ...(opts.workers && { workers: opts.workers }),
      }),
    onEvict: (job) => rmSync(job.payload.output, { force: true }),
  });

  type Reply = { status: number; body: unknown } | 'streamed';

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<Reply> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const method = req.method ?? 'GET';

    if (method === 'GET' && url.pathname === '/healthz') return { status: 200, body: { ok: true } };

    if (url.pathname === '/render') {
      if (method !== 'POST') throw new HttpError(405, 'use POST /render');
      const result = validateClip(await readJson(req, maxBody));
      if (!result.ok) throw new HttpError(400, 'invalid scene', result.issues);
      let clip: CompiledClip;
      try {
        clip = await compileClip(result.clip, { assetRoot });
      } catch (e) {
        if (e instanceof AssetError || e instanceof TimelineError) throw new HttpError(400, e.message);
        // A chart that doesn't agree with its data.
        if (e instanceof SceneValidationError) throw new HttpError(400, 'invalid scene', e.issues);
        throw e;
      }
      const id = randomUUID();
      const job = queue.submit({ clip, output: path.join(jobsDir, `${id}.mp4`) }, id);
      if (job.progress.total === 0) job.progress = { frame: 0, total: clip.totalFrames };
      res.setHeader('location', `/jobs/${job.id}`);
      return { status: 202, body: view(job, queue) };
    }

    if (parts[0] === 'jobs') {
      if (parts.length === 1 && method === 'GET') return { status: 200, body: queue.list().map((j) => view(j, queue)) };
      const job = parts[1] ? queue.get(parts[1]) : undefined;
      if (!job) throw new HttpError(404, 'no such job');

      if (parts.length === 2 && method === 'GET') return { status: 200, body: view(job, queue) };
      if (parts.length === 2 && method === 'DELETE') {
        if (!queue.cancel(job.id)) throw new HttpError(409, `job is already ${job.status}`);
        return { status: 202, body: view(job, queue) };
      }
      if (parts.length === 3 && parts[2] === 'output' && method === 'GET') {
        if (job.status !== 'done') throw new HttpError(409, `job is ${job.status}; output not available`);
        const { size } = statSync(job.payload.output);
        res.writeHead(200, {
          'content-type': 'video/mp4',
          'content-length': size,
          'content-disposition': `attachment; filename="${job.id}.mp4"`,
        });
        createReadStream(job.payload.output).pipe(res);
        return 'streamed';
      }
    }
    throw new HttpError(404, 'not found');
  };

  const server = createServer((req, res) => {
    route(req, res).then(
      (reply) => {
        if (reply !== 'streamed') send(res, reply.status, reply.body);
      },
      (err: unknown) => {
        if (res.headersSent) {
          res.destroy();
        } else if (err instanceof HttpError) {
          send(res, err.status, { error: err.message, ...(err.details !== undefined && { details: err.details }) });
        } else {
          send(res, 500, { error: 'internal error' });
          console.error(err);
        }
      },
    );
  });

  await new Promise<void>((resolve) => server.listen(opts.port ?? 8787, opts.host ?? '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    url: `http://${addr.address}:${addr.port}`,
    queue,
    close: async () => {
      queue.cancelAll();
      await queue.idle();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
