/**
 * Measures frame throughput for an example scene.
 *
 *   node scripts/bench.ts [scene.json] [--workers 1,2,4,8] [--runs 2]
 *
 * "render" = SVG build + resvg rasterize, frames discarded (NullSink).
 * "encode" = full pipeline into ffmpeg/libx264 (preset medium, crf 18).
 * "cached" = full pipeline with a warm frame cache.
 * Reports the best of N runs for each configuration.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compileClip } from '../src/compile.ts';
import { NullSink } from '../src/render/encoder.ts';
import { renderClip, type RenderOptions } from '../src/render/render.ts';
import { loadClipFile } from '../src/scene/validate.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { workers: { type: 'string' }, runs: { type: 'string' } },
});
const file = positionals[0] ?? 'examples/showcase.json';
const cores = availableParallelism();
const workerCounts = (values.workers ?? `1,2,4,6,8,${Math.max(1, cores - 2)}`).split(',').map(Number);
const runs = Number(values.runs ?? 3);

const clip = await compileClip(await loadClipFile(file), { baseDir: path.dirname(path.resolve(file)) });
const scratch = mkdtempSync(path.join(tmpdir(), 'clipforge-bench-'));

async function best(opts: () => RenderOptions): Promise<number> {
  let fps = 0;
  for (let i = 0; i < runs; i++) fps = Math.max(fps, (await renderClip(clip, opts())).framesPerSecond);
  return fps;
}

console.log(`# clipforge bench: ${file}`);
console.log(`${clip.totalFrames} frames, ${clip.width}x${clip.height} @ ${clip.fps}fps, ${clip.timeline.duration.toFixed(1)}s of video`);
console.log(`${cpus()[0]?.model ?? 'unknown CPU'}, ${cores} logical cores, Node ${process.versions.node}\n`);
console.log('| workers | render only (fps) | speedup | render + encode (fps) |');
console.log('|--------:|------------------:|--------:|----------------------:|');

let base = 0;
for (const w of workerCounts) {
  const render = await best(() => ({ sink: new NullSink(), workers: w, cacheDir: null }));
  base ||= render;
  const encode = await best(() => ({ output: path.join(scratch, 'out.mp4'), workers: w, cacheDir: null }));
  console.log(`| ${w} | ${render.toFixed(1)} | ${(render / base).toFixed(2)}x | ${encode.toFixed(1)} |`);
}

const cacheDir = path.join(scratch, 'cache');
const w = workerCounts[workerCounts.length - 1] ?? 1;
const cold = await renderClip(clip, { output: path.join(scratch, 'out.mp4'), workers: w, cacheDir });
const warm = await best(() => ({ output: path.join(scratch, 'out.mp4'), workers: w, cacheDir }));
const warmRender = await best(() => ({ sink: new NullSink(), workers: w, cacheDir }));
console.log(`\ncache (${w} workers): cold ${cold.framesPerSecond.toFixed(1)} fps -> warm ${warm.toFixed(1)} fps with encode, ${warmRender.toFixed(1)} fps render only`);
console.log(`unique frames rasterized: ${cold.cacheMisses}, in-chunk repeats skipped: ${cold.repeats}`);
rmSync(scratch, { recursive: true, force: true });
