/**
 * Regenerates every picture in the README and docs from the examples.
 *
 *   npm run build && npm run docs:media
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileClip } from '../../src/compile.ts';
import { PAIRING_NAMES } from '../../src/design/palette.ts';
import { loadClipFile } from '../../src/node/load.ts';
import { makeGifPreview } from '../../src/render/encoder.ts';
import { renderFrameSvg } from '../../src/render/frame.ts';
import { rasterizePng } from '../../src/render/rasterize.ts';
import { renderClip } from '../../src/render/render.ts';
import { parseClip } from '../../src/scene/validate.ts';
import { startStudio } from '../../src/studio/server.ts';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const examples = path.join(repo, 'examples');
const docs = path.join(repo, 'docs');
const scratch = mkdtempSync(path.join(tmpdir(), 'overscan-media-'));
mkdirSync(path.join(examples, 'out'), { recursive: true });
mkdirSync(docs, { recursive: true });

/** Tile PNG frames into one image. */
function sheet(frames: Buffer[], columns: number, width: number, output: string): void {
  const dir = mkdtempSync(path.join(scratch, 'sheet-'));
  frames.forEach((png, i) => writeFileSync(path.join(dir, `${String(i).padStart(3, '0')}.png`), png));
  const rows = Math.ceil(frames.length / columns);
  const filter = `scale=${width}:-2:flags=lanczos,tile=${columns}x${rows}:padding=16:color=white`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, '%03d.png'), '-vf', filter, '-frames:v', '1', '-q:v', '2', output]);
  console.log(`wrote ${path.relative(repo, output)}`);
}

async function stills(file: string, seconds: number[]): Promise<Buffer[]> {
  const clip = await compileClip(await loadClipFile(path.join(examples, file)), { baseDir: examples });
  return seconds.map((s) => rasterizePng(renderFrameSvg(clip, Math.round(s * clip.fps))));
}

// The example videos, and a GIF of the first.
for (const name of ['blackout', 'eclipse']) {
  const clip = await compileClip(await loadClipFile(path.join(examples, `${name}.json`)), { baseDir: examples });
  const output = path.join(examples, 'out', `${name}.mp4`);
  await renderClip(clip, { output });
  console.log(`wrote ${path.relative(repo, output)}`);
}
await makeGifPreview(path.join(examples, 'out/blackout.mp4'), path.join(docs, 'blackout.gif'), { width: 300, fps: 12 });
console.log('wrote docs/blackout.gif');

sheet(await stills('blackout.json', [3, 5.3, 9.4, 15.5, 20]), 5, 360, path.join(docs, 'stills-blackout.jpg'));
sheet(await stills('eclipse.json', [3, 8.2, 10.5, 12.2, 22]), 5, 360, path.join(docs, 'stills-eclipse.jpg'));

// Every pairing.
const pairings = await compileClip(
  parseClip({ scenes: PAIRING_NAMES.map((palette) => ({ type: 'title', duration: 1, text: palette.replace('-', '\n'), palette, size: 230 })) }),
);
sheet(PAIRING_NAMES.map((_, i) => rasterizePng(renderFrameSvg(pairings, i * 30))), 12, 150, path.join(docs, 'pairings.jpg'));

// The studio, wide and narrow.
const studio = await startStudio({ file: path.join(examples, 'blackout.json'), port: 0 });
const browser = await chromium.launch({ channel: 'chrome' });
for (const [name, width, height] of [['studio', 1440, 900], ['studio-narrow', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.goto(studio.url);
  await page.locator('.frame svg').waitFor();
  if (width > 900) {
    await page.locator('.text-clip').nth(2).click();
    const ruler = await page.locator('.ruler').boundingBox();
    const slot = await page.locator('.clip-slot').first().boundingBox();
    if (ruler && slot) await page.mouse.click(ruler.x + (285.5 * (slot.width + 1)) / 780, ruler.y + 8);
  } else {
    await page.getByRole('slider').fill('285');
    await page.getByRole('slider').blur();
  }
  await page.mouse.move(width / 2, 2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(docs, `${name}.png`) });
  console.log(`wrote docs/${name}.png`);
}
await browser.close();
await studio.close();
rmSync(scratch, { recursive: true, force: true });
