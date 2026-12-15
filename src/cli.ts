#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { AssetError, compileClip, type CompiledClip } from './compile.ts';
import { renderFrameSvg } from './render/frame.ts';
import { rasterizePng } from './render/rasterize.ts';
import { defaultWorkers, renderClip } from './render/render.ts';
import { loadClipFile } from './node/load.ts';
import { lintClip } from './scene/lint.ts';
import { SceneValidationError } from './scene/validate.ts';
import { startServer } from './server/server.ts';
import { startStudio } from './studio/server.ts';
import { TimelineError } from './timeline/timeline.ts';

const HELP = `clipforge - declarative scenes in, vertical MP4 out

Usage:
  clipforge render <scene.json> -o <out.mp4> [--fps 30] [--workers N] [--preview out.gif]
                   [--cache-dir DIR | --no-cache] [--cache-max-mb 2048] [--crf 18] [--preset medium]
  clipforge studio <scene.json> [--port 4400]      edit a scene file in the browser
  clipforge validate <scene.json>
  clipforge still <scene.json> --at <seconds> -o <frame.png>
  clipforge serve [--port 8787] [--host 127.0.0.1] [--concurrency 1] [--workers N]
                  [--assets DIR] [--jobs-dir DIR]

Options:
  -o, --output     output file
      --fps        override the scene's frame rate
      --workers    worker threads (default: ${defaultWorkers()})
      --preview    also write a small looping GIF preview
      --cache-dir  frame cache directory (default: .clipforge-cache)
      --no-cache   disable the frame cache
      --cache-max-mb  delete the oldest cached frames past this size (default: 2048)
  -h, --help       show this help
`;

const options = {
  output: { type: 'string', short: 'o' },
  fps: { type: 'string' },
  workers: { type: 'string' },
  preview: { type: 'string' },
  'cache-dir': { type: 'string' },
  'no-cache': { type: 'boolean' },
  'cache-max-mb': { type: 'string' },
  crf: { type: 'string' },
  preset: { type: 'string' },
  at: { type: 'string' },
  port: { type: 'string' },
  host: { type: 'string' },
  concurrency: { type: 'string' },
  assets: { type: 'string' },
  'jobs-dir': { type: 'string' },
  quiet: { type: 'boolean', short: 'q' },
  help: { type: 'boolean', short: 'h' },
} as const;

class UsageError extends Error {}

function int(value: string | undefined, name: string, min = 1): number | undefined {
  if (value === undefined) return undefined;
  const v = Number(value);
  if (!Number.isInteger(v) || v < min) throw new UsageError(`--${name} must be an integer >= ${min}`);
  return v;
}

function printWarnings(clip: CompiledClip): void {
  for (const { path: at, message } of lintClip(clip)) console.error(`warning: ${at}: ${message}`);
}

/** Keep the process alive until Ctrl-C or a kill, then close cleanly. */
function untilStopped(close: () => Promise<void>): Promise<number> {
  return new Promise((resolve, reject) => {
    const stop = () => void close().then(() => resolve(0), reject);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

function bar(done: number, total: number, width = 28): string {
  const filled = Math.round((done / total) * width);
  return `[${'#'.repeat(filled)}${'.'.repeat(width - filled)}]`;
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true });
  const [command, file] = positionals;
  if (values.help || !command) {
    process.stdout.write(HELP);
    return command || values.help ? 0 : 1;
  }

  switch (command) {
    case 'validate': {
      if (!file) throw new UsageError('validate needs a scene file');
      const clip = await loadClipFile(file);
      const compiled = await compileClip(clip, { baseDir: path.dirname(path.resolve(file)) });
      const kinds = clip.scenes.map((s) => s.type).join(', ');
      console.log(
        `ok  ${file}: ${clip.scenes.length} scenes (${kinds}), ${compiled.timeline.duration.toFixed(2)}s, ` +
          `${compiled.totalFrames} frames @ ${compiled.fps}fps, ${clip.width}x${clip.height}`,
      );
      printWarnings(compiled);
      return 0;
    }

    case 'render': {
      if (!file) throw new UsageError('render needs a scene file');
      if (!values.output) throw new UsageError('render needs -o <out.mp4>');
      const clip = await loadClipFile(file);
      const fps = int(values.fps, 'fps');
      const compiled = await compileClip(clip, { baseDir: path.dirname(path.resolve(file)), ...(fps && { fps }) });
      if (!values.quiet) printWarnings(compiled);
      const ac = new AbortController();
      process.once('SIGINT', () => ac.abort(new Error('interrupted')));
      const tty = process.stderr.isTTY && !values.quiet;
      const workers = int(values.workers, 'workers');
      const crf = int(values.crf, 'crf', 0);
      const cacheMb = int(values['cache-max-mb'], 'cache-max-mb');
      const stats = await renderClip(compiled, {
        output: values.output,
        cacheDir: values['no-cache'] ? null : (values['cache-dir'] ?? '.clipforge-cache'),
        signal: ac.signal,
        ...(cacheMb && { cacheMaxBytes: cacheMb * 1024 ** 2 }),
        ...(workers && { workers }),
        ...(crf !== undefined && { crf }),
        ...(values.preset && { preset: values.preset }),
        ...(values.preview && { preview: values.preview }),
        onProgress: tty
          ? (p) => process.stderr.write(`\r${bar(p.frame, p.total)} ${p.frame}/${p.total} frames  ${p.fps.toFixed(0)} fps `)
          : undefined,
      });
      if (tty) process.stderr.write('\n');
      if (!values.quiet) {
        console.log(
          `wrote ${values.output}: ${stats.frames} frames (${stats.videoSeconds.toFixed(2)}s) in ` +
            `${(stats.elapsedMs / 1000).toFixed(2)}s = ${stats.framesPerSecond.toFixed(1)} fps ` +
            `[${stats.workers} workers, cache ${stats.cacheHits} hit / ${stats.cacheMisses} miss, ${stats.repeats} repeats]`,
        );
        if (values.preview) console.log(`wrote ${values.preview}`);
      }
      return 0;
    }

    case 'still': {
      if (!file) throw new UsageError('still needs a scene file');
      if (!values.output || values.at === undefined) throw new UsageError('still needs --at <seconds> and -o <frame.png>');
      const at = Number(values.at);
      if (!Number.isFinite(at) || at < 0) throw new UsageError('--at must be a non-negative number of seconds');
      const compiled = await compileClip(await loadClipFile(file), { baseDir: path.dirname(path.resolve(file)) });
      const frame = Math.min(compiled.totalFrames - 1, Math.round(at * compiled.fps));
      await writeFile(values.output, rasterizePng(renderFrameSvg(compiled, frame)));
      console.log(`wrote ${values.output} (frame ${frame})`);
      return 0;
    }

    case 'studio': {
      if (!file) throw new UsageError('studio needs a scene file (a new one is created when you save)');
      const port = int(values.port, 'port', 0) ?? 4400;
      const workers = int(values.workers, 'workers');
      const studio = await startStudio({
        file,
        port,
        cacheDir: values['no-cache'] ? null : (values['cache-dir'] ?? '.clipforge-cache'),
        ...(workers && { workers }),
      }).catch((err: unknown) => {
        if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new UsageError(`port ${port} is in use; pick another with --port`);
        throw err;
      });
      console.log(`editing ${file} at ${studio.url}`);
      return await untilStopped(() => studio.close());
    }

    case 'serve': {
      const workers = int(values.workers, 'workers');
      const server = await startServer({
        port: int(values.port, 'port', 0) ?? 8787,
        host: values.host ?? '127.0.0.1',
        concurrency: int(values.concurrency, 'concurrency') ?? 1,
        ...(workers && { workers }),
        ...(values.assets && { assetRoot: path.resolve(values.assets) }),
        ...(values['jobs-dir'] && { jobsDir: path.resolve(values['jobs-dir']) }),
        cacheDir: values['no-cache'] ? null : (values['cache-dir'] ?? '.clipforge-cache'),
      });
      console.log(`clipforge render service listening on ${server.url}`);
      return await untilStopped(() => server.close());
    }

    default:
      throw new UsageError(`unknown command "${command}"`);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    const usage = err instanceof UsageError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') === true;
    if (usage || err instanceof SceneValidationError || err instanceof TimelineError || err instanceof AssetError) {
      console.error(`error: ${(err as Error).message}`);
      process.exitCode = usage ? 2 : 1;
    } else {
      console.error(err instanceof Error ? (err.stack ?? err.message) : err);
      process.exitCode = 1;
    }
  },
);
