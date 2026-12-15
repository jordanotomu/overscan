import { availableParallelism } from 'node:os';
import type { CompiledClip } from '../compile.ts';
import { fontDigest } from '../text/fonts.ts';
import { CACHE_VERSION } from './cache.ts';
import { FfmpegEncoder, makeGifPreview, type FrameSink } from './encoder.ts';
import type { ChunkRequest, ChunkResult, FrameWorkerData } from './frame-worker.ts';
import { chunkRange, orderedMap } from './ordered.ts';
import { WorkerPool } from './pool.ts';

export interface RenderProgress {
  frame: number;
  total: number;
  /** Rendered frames per second so far (wall clock). */
  fps: number;
}

export interface RenderOptions {
  /** Output .mp4 path. Ignored if `sink` is given. */
  output?: string;
  /** Custom frame destination (e.g. NullSink for benchmarks). */
  sink?: FrameSink;
  /** Worker threads. Default: about two thirds of the logical cores (ffmpeg needs headroom). */
  workers?: number;
  /** Frames per worker task. Default: picked from total frames and worker count. */
  chunkSize?: number;
  /** Directory for the frame cache, or null to disable caching. */
  cacheDir?: string | null;
  /** Also write a GIF preview here. Requires `output`. */
  preview?: string;
  crf?: number;
  preset?: string;
  onProgress?: (p: RenderProgress) => void;
  signal?: AbortSignal;
}

export interface RenderStats {
  frames: number;
  /** Seconds of video produced. */
  videoSeconds: number;
  elapsedMs: number;
  /** End-to-end throughput, including encoding. */
  framesPerSecond: number;
  workers: number;
  chunkSize: number;
  cacheHits: number;
  cacheMisses: number;
  repeats: number;
  /** Summed across workers (CPU time, not wall time). */
  svgMs: number;
  rasterMs: number;
}

/**
 * Rasterization competes with ffmpeg's own encoder threads, so leave about a
 * third of the machine to the encoder. On a 12-core M4 Pro, 8 workers beat 11
 * end to end (see README performance notes).
 */
export const defaultWorkers = (): number => Math.max(1, Math.floor(availableParallelism() * 0.67));

const ext = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
const WORKER_URL = new URL(`./frame-worker${ext}`, import.meta.url);

/**
 * Render a compiled clip. Frame ranges are farmed out to a worker pool;
 * results are reassembled in order and streamed into the sink (ffmpeg by
 * default) with bounded memory.
 */
export async function renderClip(clip: CompiledClip, opts: RenderOptions = {}): Promise<RenderStats> {
  const workers = Math.max(1, Math.min(opts.workers ?? defaultWorkers(), clip.totalFrames));
  // Small chunks keep head-of-line blocking low when frame costs vary (image
  // scenes cost more than chat scenes); the window bounds frames in memory to
  // roughly window * chunkSize * width * height * 4 bytes.
  const chunkSize = opts.chunkSize ?? 2;
  const window = workers * 2;
  const chunks = chunkRange(clip.totalFrames, chunkSize);
  const signal = opts.signal;
  signal?.throwIfAborted();

  let sink = opts.sink;
  if (!sink) {
    if (!opts.output) throw new Error('renderClip needs either `output` or `sink`');
    sink = new FfmpegEncoder({
      output: opts.output,
      width: clip.width,
      height: clip.height,
      fps: clip.fps,
      ...(opts.crf !== undefined && { crf: opts.crf }),
      ...(opts.preset !== undefined && { preset: opts.preset }),
    });
  }

  const workerData: FrameWorkerData = {
    clip,
    cacheDir: opts.cacheDir ?? null,
    salt: `v${CACHE_VERSION}|${fontDigest()}|${clip.assetsDigest}|${clip.width}x${clip.height}`,
  };
  const pool = new WorkerPool<ChunkRequest, ChunkResult>(WORKER_URL, workers, workerData);
  const stats: RenderStats = {
    frames: clip.totalFrames,
    videoSeconds: clip.totalFrames / clip.fps,
    elapsedMs: 0,
    framesPerSecond: 0,
    workers,
    chunkSize,
    cacheHits: 0,
    cacheMisses: 0,
    repeats: 0,
    svgMs: 0,
    rasterMs: 0,
  };

  const onAbort = () => void pool.close();
  signal?.addEventListener('abort', onAbort, { once: true });
  const t0 = performance.now();
  let written = 0;
  let last: Uint8Array | undefined;
  try {
    const results = orderedMap(chunks, window, (c) => pool.run(c), signal);
    for await (const chunk of results) {
      stats.cacheHits += chunk.stats.hits;
      stats.cacheMisses += chunk.stats.misses;
      stats.repeats += chunk.stats.repeats;
      stats.svgMs += chunk.stats.svgMs;
      stats.rasterMs += chunk.stats.rasterMs;
      for (const frame of chunk.frames) {
        signal?.throwIfAborted();
        if (frame) last = new Uint8Array(frame);
        if (!last) throw new Error('first frame of a chunk was a repeat');
        await sink.write(last);
        written++;
      }
      opts.onProgress?.({ frame: written, total: clip.totalFrames, fps: written / ((performance.now() - t0) / 1000) });
    }
    await sink.close();
  } catch (err) {
    await sink.abort();
    throw signal?.aborted ? (signal.reason as Error) : err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await pool.close();
  }

  stats.elapsedMs = performance.now() - t0;
  stats.framesPerSecond = clip.totalFrames / (stats.elapsedMs / 1000);
  if (opts.preview && opts.output) await makeGifPreview(opts.output, opts.preview);
  return stats;
}
