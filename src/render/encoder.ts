import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { rm } from 'node:fs/promises';
import type { Readable, Writable } from 'node:stream';

/** Destination for rendered frames, in order. */
export interface FrameSink {
  write(rgba: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface EncoderOptions {
  output: string;
  width: number;
  height: number;
  fps: number;
  /** x264 constant rate factor; lower is higher quality. */
  crf?: number;
  preset?: string;
  ffmpegPath?: string;
}

export class FfmpegError extends Error {
  override name = 'FfmpegError';
}

/** ffmpeg arguments for raw RGBA on stdin -> H.264 MP4 (BT.709, yuv420p, faststart). */
export function ffmpegArgs(o: EncoderOptions): string[] {
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${o.width}x${o.height}`, '-r', String(o.fps),
    '-i', 'pipe:0',
    '-an',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', o.preset ?? 'medium', '-crf', String(o.crf ?? 18),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart',
    o.output,
  ];
}

/**
 * Streams raw frames into an ffmpeg child process over stdin, honoring
 * backpressure: write() resolves only once ffmpeg has drained the pipe.
 */
export class FfmpegEncoder implements FrameSink {
  private readonly proc: ChildProcessByStdio<Writable, null, Readable>;
  private readonly exited: Promise<number | null>;
  private stderr = '';
  private failed: Error | undefined;
  private readonly output: string;

  constructor(opts: EncoderOptions) {
    this.output = opts.output;
    this.proc = spawn(opts.ffmpegPath ?? 'ffmpeg', ffmpegArgs(opts), { stdio: ['pipe', 'ignore', 'pipe'] });
    this.proc.stderr.on('data', (d: Buffer) => {
      this.stderr = (this.stderr + d.toString()).slice(-4000);
    });
    this.exited = new Promise((resolve) => {
      this.proc.on('error', (err) => {
        this.failed = new FfmpegError(`could not start ffmpeg: ${err.message}`);
        resolve(null);
      });
      this.proc.on('close', (code) => resolve(code));
    });
    // EPIPE surfaces here if ffmpeg dies mid-stream; the exit code tells the story.
    this.proc.stdin.on('error', () => undefined);
  }

  private error(): Error {
    return this.failed ?? new FfmpegError(`ffmpeg failed: ${this.stderr.trim() || 'unknown error'}`);
  }

  async write(rgba: Uint8Array): Promise<void> {
    if (this.failed || this.proc.exitCode !== null) throw this.error();
    const ok = this.proc.stdin.write(rgba);
    if (ok) return;
    await new Promise<void>((resolve, reject) => {
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(this.error());
      };
      const cleanup = () => {
        this.proc.stdin.off('drain', onDrain);
        this.proc.off('close', onClose);
      };
      this.proc.stdin.once('drain', onDrain);
      this.proc.once('close', onClose);
    });
  }

  async close(): Promise<void> {
    this.proc.stdin.end();
    const code = await this.exited;
    if (code !== 0) throw this.error();
  }

  async abort(): Promise<void> {
    this.proc.stdin.destroy();
    this.proc.kill('SIGKILL');
    await this.exited;
    await rm(this.output, { force: true });
  }
}

/** Discards frames; used to benchmark rendering without encoding. */
export class NullSink implements FrameSink {
  frames = 0;
  write(): Promise<void> {
    this.frames++;
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
  abort(): Promise<void> {
    return Promise.resolve();
  }
}

/** Run ffmpeg to completion, rejecting with its stderr on failure. */
export function runFfmpeg(args: string[], ffmpegPath = 'ffmpeg'): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    proc.on('error', (e) => reject(new FfmpegError(`could not start ffmpeg: ${e.message}`)));
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new FfmpegError(`ffmpeg failed: ${stderr.trim()}`))));
  });
}

/** Make a small looping GIF preview from a rendered video (two-pass palette). */
export function makeGifPreview(input: string, output: string, opts: { width?: number; fps?: number } = {}): Promise<void> {
  const width = opts.width ?? 320;
  const fps = opts.fps ?? 12;
  const filter =
    `fps=${fps},scale=${width}:-2:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
  return runFfmpeg(['-i', input, '-vf', filter, '-loop', '0', output]);
}
