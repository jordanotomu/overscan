/**
 * clipforge: a programmatic short-form video engine.
 *
 *   scene (JSON or builder) -> validate -> compile -> timeline -> SVG per frame
 *   -> resvg (worker pool, content-hash cache) -> RGBA -> ffmpeg -> MP4
 */
import path from 'node:path';
import { compileClip, type CompileOptions } from './compile.ts';
import { renderClip, type RenderOptions, type RenderStats } from './render/render.ts';
import type { Clip, ClipInput } from './scene/schema.ts';
import { loadClipFile } from './node/load.ts';
import { parseClip } from './scene/validate.ts';

export { clip, ClipBuilder, ChatBuilder } from './scene/builder.ts';
export * from './scene/schema.ts';
export { loadClipFile } from './node/load.ts';
export { parseClip, validateClip, SceneValidationError, type ValidationIssue, type ValidationResult } from './scene/validate.ts';
export { lintClip } from './scene/lint.ts';
export { PAIRINGS, PAIRING_NAMES, contrast, type Pairing } from './design/palette.ts';
export { compileClip, AssetError, type CompiledClip, type CompiledScene, type CompileOptions } from './compile.ts';
export { renderFrameSvg } from './render/frame.ts';
export { rasterize, rasterizePng } from './render/rasterize.ts';
export { renderClip, defaultWorkers, type RenderOptions, type RenderStats, type RenderProgress } from './render/render.ts';
export { FfmpegEncoder, NullSink, makeGifPreview, type FrameSink } from './render/encoder.ts';
export { WorkerPool, serveWorker } from './render/pool.ts';
export { orderedMap, chunkRange } from './render/ordered.ts';
export { DiskFrameCache, frameKey, trimCache, DEFAULT_CACHE_BYTES, type FrameCache } from './render/cache.ts';
export { getEasing, cubicBezier, EASING_NAMES, type EasingName, type EasingFn } from './timeline/easing.ts';
export { buildTimeline, stateAt, TimelineError, type Timeline } from './timeline/timeline.ts';
export { startServer, type ServerOptions, type RunningServer } from './server/server.ts';
export { startStudio, type StudioOptions, type RunningStudio } from './studio/server.ts';
export { JobQueue, type Job, type JobStatus } from './server/jobs.ts';

/**
 * One-call API: validate (if needed), compile and render a clip to an MP4.
 * Relative image paths resolve against `baseDir` (default: cwd).
 */
export async function render(
  input: Clip | ClipInput | string,
  output: string,
  opts: Omit<RenderOptions, 'output' | 'sink'> & CompileOptions = {},
): Promise<RenderStats> {
  const { baseDir, fps, assetRoot, ...renderOpts } = opts;
  const isFile = typeof input === 'string';
  const clip = isFile ? await loadClipFile(input) : parseClip(input);
  const compiled = await compileClip(clip, {
    baseDir: baseDir ?? (isFile ? path.dirname(path.resolve(input)) : process.cwd()),
    ...(fps !== undefined && { fps }),
    ...(assetRoot !== undefined && { assetRoot }),
  });
  return renderClip(compiled, { ...renderOpts, output });
}
