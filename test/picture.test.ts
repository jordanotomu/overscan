import { existsSync, rmSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DiskFrameCache, trimCache } from '../src/render/cache.ts';
import { frameLayers, renderFrameSvg } from '../src/render/frame.ts';
import { decodeImages, PictureCompositor } from '../src/render/picture.ts';
import { rasterize } from '../src/render/rasterize.ts';
import { compile, tmp } from './helpers.ts';

const dir = tmp('clipforge-trim-');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('photo frames', () => {
  it.each([
    ['full bleed, dimmed, with a caption', { src: 'assets/arcade.jpg', dim: 0.3, caption: { text: 'Union Station' } }],
    ['windowed', { src: 'assets/capitol.jpg', window: { edge: 'bottom', size: 0.61 }, caption: { text: 'Six\nmiles' } }],
  ])('%s: composed from decoded pixels, they match resvg to within 2 levels', async (_, scene) => {
    const clip = await compile({
      scenes: [{ type: 'image', duration: 1, kenBurns: { from: { scale: 1, x: 0.3, y: 0.2 }, to: { scale: 1.3, x: 0.8, y: 0.7 } }, ...scene }],
    });
    const compositor = new PictureCompositor(decodeImages(clip));
    for (const frame of [0, 13, 29]) {
      const reference = rasterize(renderFrameSvg(clip, frame)).pixels;
      const layers = frameLayers(clip, frame) ?? expect.fail('no layers');
      const composed = compositor.render(layers, clip.width, clip.height) ?? expect.fail('not decoded');
      let worst = 0;
      for (let i = 0; i < reference.length; i++) worst = Math.max(worst, Math.abs((reference[i] ?? 0) - (composed[i] ?? 0)));
      expect(worst).toBeLessThanOrEqual(2);
    }
  });

  it('shrinks photos that are far larger than any scene draws them', async () => {
    const clip = await compile({ width: 108, height: 192, scenes: [{ type: 'image', duration: 1, src: 'assets/capitol.jpg' }] });
    const [image] = decodeImages(clip).values();
    expect(image?.width).toBe(192);
  });
});

describe('trimCache', () => {
  it('deletes the least recently used frames first and stays under the limit', async () => {
    const cache = new DiskFrameCache(dir);
    const noise = new Uint8Array(10_000).map((_, i) => (i * 2654435761) >>> 13);
    const keys = ['a', 'b', 'c', 'd'].map((c) => c.repeat(64));
    const file = (key: string) => path.join(dir, key.slice(0, 2), `${key.slice(2)}.rgba.zst`);
    keys.forEach((key, i) => {
      cache.set(key, noise);
      utimesSync(file(key), 1000 + i, 1000 + i);
    });
    const total = await trimCache(dir, Infinity);
    cache.get(keys[0] as string); // now the most recently used
    const left = await trimCache(dir, total * 0.6);
    expect(left).toBeLessThanOrEqual(total * 0.6);
    expect(keys.map((k) => existsSync(file(k)))).toEqual([true, false, false, true]);
  });
});
