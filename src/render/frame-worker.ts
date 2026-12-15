/**
 * Worker thread entry: renders a contiguous range of frames to RGBA.
 * For each frame: build SVG -> hash -> cache lookup -> rasterize on miss.
 */
import { workerData } from 'node:worker_threads';
import type { CompiledClip } from '../layout.ts';
import '../node/fonts.ts';
import { DiskFrameCache, frameKey, type FrameCache } from './cache.ts';
import { frameLayers, renderFrameSvg } from './frame.ts';
import { PictureCompositor, type DecodedImage } from './picture.ts';
import { serveWorker } from './pool.ts';
import { rasterize } from './rasterize.ts';

export interface FrameWorkerData {
  clip: CompiledClip;
  cacheDir: string | null;
  /** Mixed into every cache key (cache version, font and asset digests). */
  salt: string;
  /** Photos, decoded once by the main thread into shared memory. */
  images: Map<string, DecodedImage>;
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

const { clip, cacheDir, salt, images } = workerData as FrameWorkerData;
const cache: FrameCache | null = cacheDir ? new DiskFrameCache(cacheDir) : null;
const compositor = new PictureCompositor(images);

/** Copy into a fresh, transferable ArrayBuffer (resvg's buffers can't be transferred). */
function detachable(buf: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

function draw(frame: number, svg: string): ArrayBuffer {
  const layers = frameLayers(clip, frame);
  const composed = layers && compositor.render(layers, clip.width, clip.height);
  return composed ? composed.buffer : detachable(rasterize(svg).pixels);
}

serveWorker<ChunkRequest, ChunkResult>(({ start, end }, transfer) => {
  const stats: ChunkStats = { hits: 0, misses: 0, repeats: 0, svgMs: 0, rasterMs: 0 };
  const frames: (ArrayBuffer | null)[] = [];
  let prevKey = '';
  for (let f = start; f < end; f++) {
    let t0 = performance.now();
    const svg = renderFrameSvg(clip, f);
    const key = frameKey(svg, salt);
    stats.svgMs += performance.now() - t0;

    if (key === prevKey) {
      stats.repeats++;
      frames.push(null);
      continue;
    }
    prevKey = key;

    const cached = cache?.get(key);
    let pixels: ArrayBuffer;
    if (cached) {
      stats.hits++;
      pixels = detachable(cached);
    } else {
      t0 = performance.now();
      pixels = draw(f, svg);
      stats.rasterMs += performance.now() - t0;
      stats.misses++;
      cache?.set(key, new Uint8Array(pixels));
    }
    transfer(pixels);
    frames.push(pixels);
  }
  return { start, frames, stats };
});
