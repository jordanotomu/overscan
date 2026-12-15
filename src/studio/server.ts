import { createReadStream } from 'node:fs';
import { readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileClip } from '../compile.ts';
import { FONT_DIR } from '../node/fonts.ts';
import { loadClipFile } from '../node/load.ts';
import { renderClip, type RenderStats } from '../render/render.ts';
import type { ClipInput } from '../scene/schema.ts';
import { SceneValidationError, validateClip } from '../scene/validate.ts';
import { JobQueue, type Job } from '../server/jobs.ts';
import { FONT_FILES } from '../text/fonts.ts';
import type { ApiError, Project, RenderJob, SaveRequest, SaveResult } from './api.ts';
import { listData, listImages, resolveInside, revisionOf, writeAtomic } from './files.ts';
import { formatDocument } from './format.ts';

export interface StudioOptions {
  /** Scene file to edit. Created on first save if it doesn't exist. */
  file: string;
  port?: number;
  cacheDir?: string | null;
  workers?: number;
}

export interface RunningStudio {
  url: string;
  close(): Promise<void>;
}

const APP_DIR = fileURLToPath(new URL('../../dist/studio-app/', import.meta.url));
const MAX_BODY = 4 * 1024 * 1024;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
};

/** What a scene file that doesn't exist yet opens with. */
const STARTER: ClipInput = { version: 1, fps: 30, scenes: [{ type: 'title', duration: 2, text: 'First scene' }] };

class HttpError extends Error {
  readonly status: number;
  readonly body: ApiError;
  constructor(status: number, body: ApiError) {
    super(body.error);
    this.status = status;
    this.body = body;
  }
}

/**
 * The studio can write to disk, and any web page can send requests to
 * localhost. Two checks keep other sites out: the Host must be a local name
 * (stops DNS rebinding), and a write must come from this very origin.
 */
export function rejectForeign(req: Pick<IncomingMessage, 'method' | 'headers'>): string | undefined {
  const host = req.headers.host ?? '';
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return 'unknown host';
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const { origin } = req.headers;
  if (origin !== undefined && origin !== `http://${host}`) return 'writes must come from the studio page';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return 'writes must come from the studio page';
  // A plain HTML form can't send this type, so it always forces a CORS preflight, which is never granted.
  if (req.method !== 'DELETE' && !req.headers['content-type']?.startsWith('application/json')) return 'send application/json';
  return undefined;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, { error: 'the scene file is too large' });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, { error: 'the request is not valid JSON' });
  }
}

interface RenderPayload {
  output: string;
}

/**
 * Serve the editor for one scene file on 127.0.0.1.
 *   GET    /api/project        the document, its revision, and the folder's images and data
 *   PUT    /api/project        save; 409 if the file changed since `base`
 *   POST   /api/render         render the saved file to an MP4 beside it
 *   GET    /api/render/:id     progress
 *   DELETE /api/render/:id     cancel
 *   GET    /media/*            images from the scene file's folder
 */
export async function startStudio(opts: StudioOptions): Promise<RunningStudio> {
  const file = path.resolve(opts.file);
  const folder = path.dirname(file);
  const name = path.basename(file);
  const outputName = `${name.replace(/\.json$/i, '')}.mp4`;
  if (!(await stat(folder).catch(() => undefined))?.isDirectory()) throw new Error(`no such folder: ${folder}`);

  const readText = async (): Promise<string | undefined> => {
    try {
      return await readFile(file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  };
  // Refuse a broken file up front, with the same message `validate` gives.
  if ((await readText()) !== undefined) await loadClipFile(file);

  const queue = new JobQueue<RenderPayload, RenderStats>({
    concurrency: 1,
    retain: 20,
    run: async (job, signal, progress) => {
      // The same steps as `overscan render <file>`, from the saved file.
      const clip = await compileClip(await loadClipFile(file), { baseDir: folder });
      progress({ frame: 0, total: clip.totalFrames });
      const partial = path.join(folder, `.${outputName}.${job.id}.partial.mp4`);
      try {
        const stats = await renderClip(clip, {
          output: partial,
          cacheDir: opts.cacheDir ?? null,
          signal,
          onProgress: (p) => progress({ frame: p.frame, total: p.total }),
          ...(opts.workers && { workers: opts.workers }),
        });
        await rename(partial, job.payload.output);
        return stats;
      } finally {
        await rm(partial, { force: true });
      }
    },
  });

  const jobView = (job: Job<RenderPayload, RenderStats>): RenderJob => ({
    id: job.id,
    status: job.status,
    ...job.progress,
    output: outputName,
    ...(job.result && { seconds: job.result.elapsedMs / 1000 }),
    ...(job.error !== undefined && { error: job.error }),
  });

  const loadProject = async (): Promise<Project> => {
    const text = await readText();
    if (text !== undefined) {
      try {
        await loadClipFile(file);
      } catch (err) {
        if (err instanceof SceneValidationError) throw new HttpError(422, { error: `${name} has problems and can't be loaded`, issues: err.issues });
        throw err;
      }
    }
    return {
      name,
      folder,
      doc: text === undefined ? STARTER : (JSON.parse(text) as ClipInput),
      revision: text === undefined ? '' : revisionOf(text),
      images: await listImages(folder),
      data: await listData(folder),
    };
  };

  const save = async ({ doc, base }: SaveRequest): Promise<SaveResult> => {
    const result = validateClip(doc);
    if (!result.ok) throw new HttpError(422, { error: 'the scene has problems', issues: result.issues });
    const current = await readText();
    const onDisk = current === undefined ? '' : revisionOf(current);
    if (onDisk !== base) throw new HttpError(409, { error: `${name} changed on disk`, revision: onDisk });
    const text = formatDocument(doc);
    await writeAtomic(file, text);
    return { revision: revisionOf(text) };
  };

  const sendFile = async (req: IncomingMessage, res: ServerResponse, target: string, cache: string): Promise<'sent'> => {
    const { size } = await stat(target);
    const type = TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream';
    const headers: Record<string, string | number> = { 'content-type': type, 'cache-control': cache, 'accept-ranges': 'bytes' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let stream;
    if (range && (range[1] || range[2])) {
      // Browsers seek in a video with range requests.
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
        return 'sent';
      }
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      stream = createReadStream(target, { start, end });
    } else {
      res.writeHead(200, { ...headers, 'content-length': size });
      stream = createReadStream(target);
    }
    if (req.method === 'HEAD') {
      stream.destroy();
      res.end();
    } else {
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    }
    return 'sent';
  };

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<unknown> => {
    const foreign = rejectForeign(req);
    if (foreign) throw new HttpError(403, { error: foreign });
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method === 'HEAD' ? 'GET' : (req.method ?? 'GET');
    const notFound = new HttpError(404, { error: 'not found' });

    if (pathname === '/api/project') {
      if (method === 'GET') return loadProject();
      if (method === 'PUT') {
        const body = (await readBody(req)) as Partial<SaveRequest>;
        return save({ doc: body.doc as ClipInput, base: body.base ?? '' });
      }
    }
    if (pathname === '/api/render' && method === 'POST') return jobView(queue.submit({ output: path.join(folder, outputName) }));
    const jobPath = /^\/api\/render\/([\w-]+)(\/output)?$/.exec(pathname);
    if (jobPath) {
      const job = queue.get(jobPath[1] ?? '');
      if (!job) throw notFound;
      if (jobPath[2]) {
        if (job.status !== 'done' || method !== 'GET') throw notFound;
        return sendFile(req, res, job.payload.output, 'no-store');
      }
      if (method === 'GET') return jobView(job);
      if (method === 'DELETE') {
        queue.cancel(job.id);
        return jobView(job);
      }
    }
    if (method === 'GET') {
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        throw notFound;
      }
      if (decoded.startsWith('/media/')) {
        const target = /\.(?:png|jpe?g)$/i.test(decoded) ? await resolveInside(folder, decoded.slice('/media/'.length)) : undefined;
        if (!target) throw notFound;
        return sendFile(req, res, target, 'max-age=31536000, immutable');
      }
      if (decoded.startsWith('/fonts/')) {
        const font = decoded.slice('/fonts/'.length);
        if (!Object.values(FONT_FILES).includes(font)) throw notFound;
        return sendFile(req, res, path.join(FONT_DIR, font), 'max-age=3600');
      }
      const page = decoded === '/' ? 'index.html' : decoded.slice(1);
      const target = await resolveInside(APP_DIR, page);
      if (target) return sendFile(req, res, target, page.startsWith('assets/') ? 'max-age=31536000, immutable' : 'no-cache');
      if (page === 'index.html') throw new HttpError(500, { error: 'the studio app is not built; run `npm run build` first' });
    }
    throw notFound;
  };

  const server = createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    const sendJson = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    route(req, res).then(
      (body) => {
        if (body !== 'sent') sendJson(200, body);
      },
      (err: unknown) => {
        if (res.headersSent) res.destroy();
        else if (err instanceof HttpError) sendJson(err.status, err.body);
        else {
          console.error(err);
          sendJson(500, { error: err instanceof Error ? err.message : 'internal error' });
        }
      },
    );
  });

  // Loopback only, on purpose: there is no option to expose this.
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 4400, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      queue.cancelAll();
      await queue.idle();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
