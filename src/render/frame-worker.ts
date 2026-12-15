/**
 * Worker thread entry: renders a contiguous range of frames to RGBA.
 * For each frame: build SVG -> hash -> cache lookup -> rasterize on miss.
 */
import { workerData } from 'node:worker_threads';
import type { CompiledClip } from '../layout.ts';
import '../node/fonts.ts';
import { DiskFrameCache, frameKey, type FrameCache } from './cache.ts';
import { renderFrameSvg } from './frame.ts';
import { serveWorker } from './pool.ts';
import { rasterize } from './rasterize.ts';

export interface FrameWorkerData {
  clip: CompiledClip;
  cacheDir: string | null;
  /** Mixed into every cache key (cache version, font and asset digests). */
  salt: string;
}

export interface ChunkRequest {
  start: number;
  end: number;
}

export interface ChunkStats {
  hits: number;
  misses: number;
  /** Frames identical to the frame before them in the same chunk. */
  repeats: number;
  svgMs: number;
  rasterMs: number;
}

export interface ChunkResult {
  start: number;
  /** One entry per frame; null means "same pixels as the previous frame". */
  frames: (ArrayBuffer | null)[];
  stats: ChunkStats;
}

const data = workerData as FrameWorkerData;
const cache: FrameCache | null = data.cacheDir ? new DiskFrameCache(data.cacheDir) : null;

/** Copy into a fresh, transferable ArrayBuffer (resvg's buffers can't be transferred). */
function detachable(buf: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

serveWorker<ChunkRequest, ChunkResult>(({ start, end }, transfer) => {
  const stats: ChunkStats = { hits: 0, misses: 0, repeats: 0, svgMs: 0, rasterMs: 0 };
  const frames: (ArrayBuffer | null)[] = [];
  let prevKey = '';
  for (let f = start; f < end; f++) {
    let t0 = performance.now();
    const svg = renderFrameSvg(data.clip, f);
    const key = frameKey(svg, data.salt);
    stats.svgMs += performance.now() - t0;

    if (key === prevKey) {
      stats.repeats++;
      frames.push(null);
      continue;
    }
    prevKey = key;

    let pixels: Uint8Array | undefined = cache?.get(key);
    if (pixels) {
      stats.hits++;
    } else {
      t0 = performance.now();
      pixels = rasterize(svg).pixels;
      stats.rasterMs += performance.now() - t0;
      stats.misses++;
      cache?.set(key, pixels);
    }
    const ab = detachable(pixels);
    transfer(ab);
    frames.push(ab);
  }
  return { start, frames, stats };
});
