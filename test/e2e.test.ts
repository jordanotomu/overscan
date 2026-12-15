import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderClip } from '../src/render/render.ts';
import { compile, tmp } from './helpers.ts';

const dir = tmp('clipforge-e2e-');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function probe(file: string) {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-count_frames',
    '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_read_frames,pix_fmt:format=duration',
    '-of', 'json',
    file,
  ]).toString();
  return JSON.parse(out) as {
    streams: { codec_name: string; width: number; height: number; r_frame_rate: string; nb_read_frames: string; pix_fmt: string }[];
    format: { duration: string };
  };
}

describe('end-to-end render', () => {
  it('renders a 2-second 1080x1920 clip that ffprobe agrees with', async () => {
    const clip = await compile({
      fps: 30,
      scenes: [
        { type: 'caption', duration: 1, text: 'clipforge', kicker: 'e2e', animation: 'words' },
        {
          type: 'chat',
          duration: 1.25,
          transition: { type: 'slide-left', duration: 0.25 },
          contact: { name: 'Test Runner', status: 'online' },
          messages: [
            { from: 'them', text: 'ping', typing: 0.2 },
            { from: 'me', text: 'pong', typing: 0 },
          ],
          startDelay: 0.1,
        },
      ],
    });
    expect(clip.timeline.duration).toBeCloseTo(2);

    const output = path.join(dir, 'e2e.mp4');
    const preview = path.join(dir, 'e2e.gif');
    const stats = await renderClip(clip, { output, preview, workers: 4, cacheDir: null, preset: 'veryfast' });
    expect(stats.frames).toBe(60);

    const info = probe(output);
    const v = info.streams[0];
    expect(v).toMatchObject({ codec_name: 'h264', width: 1080, height: 1920, r_frame_rate: '30/1', pix_fmt: 'yuv420p' });
    expect(Number(v?.nb_read_frames)).toBe(60);
    expect(Number(info.format.duration)).toBeCloseTo(2, 1);

    expect(existsSync(preview)).toBe(true);
    expect(statSync(preview).size).toBeGreaterThan(1000);
  });

  it('removes the partial output when aborted', async () => {
    const clip = await compile({ fps: 30, scenes: [{ type: 'caption', duration: 4, text: 'abort me' }] });
    const output = path.join(dir, 'aborted.mp4');
    const ac = new AbortController();
    const run = renderClip(clip, {
      output,
      workers: 2,
      cacheDir: null,
      signal: ac.signal,
      onProgress: (p) => {
        if (p.frame >= 10) ac.abort(new Error('cancelled by test'));
      },
    });
    await expect(run).rejects.toThrow('cancelled by test');
    expect(existsSync(output)).toBe(false);
  });
});
