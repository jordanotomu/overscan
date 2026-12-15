import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { DiskFrameCache, frameKey } from '../src/render/cache.ts';
import { renderFrameSvg } from '../src/render/frame.ts';
import { renderClip } from '../src/render/render.ts';
import { compile, HashSink, smallDoc, tmp } from './helpers.ts';

const dirs: string[] = [];
const cacheDir = () => {
  const d = tmp('clipforge-cache-');
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('frame keys', () => {
  it('depend on the SVG and the salt', () => {
    expect(frameKey('<svg/>', 'a')).toBe(frameKey('<svg/>', 'a'));
    expect(frameKey('<svg/>', 'a')).not.toBe(frameKey('<svg />', 'a'));
    expect(frameKey('<svg/>', 'a')).not.toBe(frameKey('<svg/>', 'b'));
  });

  it('frame SVG is deterministic for the same clip and frame', async () => {
    const clip = await compile(smallDoc());
    const again = await compile(smallDoc());
    for (const f of [0, 7, 20]) expect(renderFrameSvg(clip, f)).toBe(renderFrameSvg(again, f));
  });
});

describe('DiskFrameCache', () => {
  it('round-trips pixels through zstd and misses unknown keys', () => {
    const cache = new DiskFrameCache(cacheDir());
    const px = new Uint8Array(64 * 64 * 4).map((_, i) => i % 251);
    expect(cache.get('ab'.repeat(32))).toBeUndefined();
    cache.set('ab'.repeat(32), px);
    expect(new Uint8Array(cache.get('ab'.repeat(32)) as Buffer)).toEqual(px);
  });
});

describe('render cache', () => {
  it('second render is served entirely from cache with identical pixels', async () => {
    const dir = cacheDir();
    const clip = await compile(smallDoc());

    const first = new HashSink();
    const s1 = await renderClip(clip, { sink: first, cacheDir: dir, workers: 3 });
    expect(s1.cacheHits + s1.cacheMisses + s1.repeats).toBe(clip.totalFrames);
    expect(s1.cacheMisses).toBeGreaterThan(0);

    const second = new HashSink();
    const s2 = await renderClip(clip, { sink: second, cacheDir: dir, workers: 3 });
    expect(s2.cacheMisses).toBe(0);
    expect(s2.cacheHits).toBe(s1.cacheHits + s1.cacheMisses);
    expect(s2.rasterMs).toBe(0);
    expect(second.frames).toEqual(first.frames);
  });

  it('only re-rasterizes frames whose content changed', async () => {
    const dir = cacheDir();
    const original = await compile(smallDoc('Rendered in parallel'));
    await renderClip(original, { sink: new HashSink(), cacheDir: dir, workers: 2 });

    // Change only the caption text: the first scene (and the fade out of it) must
    // re-render, while chat frames after the transition are cache hits.
    const edited = await compile(smallDoc('Edited caption'));
    const s = await renderClip(edited, { sink: new HashSink(), cacheDir: dir, workers: 2 });
    const captionOnScreen = Math.ceil((edited.timeline.entries[1]?.start ?? 0) * edited.fps + 0.4 * edited.fps);
    expect(s.cacheMisses).toBeGreaterThan(0);
    expect(s.cacheMisses).toBeLessThanOrEqual(captionOnScreen);
    expect(s.cacheHits).toBeGreaterThan(0);
  });

  it('detects repeated frames without rasterizing them twice', async () => {
    // A static caption with no entrance animation: after the fade-in, frames are identical.
    const clip = await compile({
      width: 108,
      height: 192,
      fps: 10,
      scenes: [{ type: 'caption', duration: 2, text: 'still', animation: 'fade' }],
    });
    const s = await renderClip(clip, { sink: new HashSink(), cacheDir: null, workers: 1, chunkSize: 20 });
    expect(s.repeats).toBeGreaterThan(10);
    expect(s.cacheMisses + s.repeats).toBe(20);
  });
});
