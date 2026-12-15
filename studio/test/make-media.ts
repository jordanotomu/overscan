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
const scratch = mkdtempSync(path.join(tmpdir(), 'clipforge-media-'));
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

async function still(file: string, seconds: number): Promise<Buffer> {
  const clip = await compileClip(await loadClipFile(path.join(examples, file)), { baseDir: examples });
  return rasterizePng(renderFrameSvg(clip, Math.round(seconds * clip.fps)));
}

// The example clips, and a GIF of the first.
for (const name of ['dc-no-car', 'last-train', 'attempt-five']) {
  const clip = await compileClip(await loadClipFile(path.join(examples, `${name}.json`)), { baseDir: examples });
  const output = path.join(examples, 'out', `${name}.mp4`);
  await renderClip(clip, { output });
  console.log(`wrote ${path.relative(repo, output)}`);
}
await makeGifPreview(path.join(examples, 'out/dc-no-car.mp4'), path.join(docs, 'demo.gif'), { width: 288, fps: 12 });
console.log('wrote docs/demo.gif');

// One still of every kind of scene.
sheet(
  await Promise.all([
    still('dc-no-car.json', 1.5),
    still('dc-no-car.json', 4),
    still('dc-no-car.json', 8.4),
    still('dc-no-car.json', 10),
    still('dc-no-car.json', 14.9),
  ]),
  5,
  360,
  path.join(docs, 'stills-dc-no-car.jpg'),
);
sheet(
  await Promise.all([
    still('last-train.json', 1.5),
    still('last-train.json', 7.5),
    still('last-train.json', 13),
    still('attempt-five.json', 4.5),
    still('attempt-five.json', 10),
  ]),
  5,
  360,
  path.join(docs, 'stills-more.jpg'),
);

// Every pairing.
const pairings = await compileClip(
  parseClip({ scenes: PAIRING_NAMES.map((palette) => ({ type: 'title', duration: 1, text: palette.replace('-', '\n'), palette, size: 230 })) }),
);
sheet(PAIRING_NAMES.map((_, i) => rasterizePng(renderFrameSvg(pairings, i * 30))), 12, 150, path.join(docs, 'pairings.jpg'));

// The studio, wide and narrow.
const studio = await startStudio({ file: path.join(examples, 'dc-no-car.json'), port: 0 });
const browser = await chromium.launch({ channel: 'chrome' });
for (const [name, width, height] of [['studio', 1440, 900], ['studio-narrow', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.goto(studio.url);
  await page.locator('.scene').nth(3).click();
  if (width > 900) {
    const ruler = await page.locator('.ruler').boundingBox();
    const slot = await page.locator('.clip-slot').first().boundingBox();
    if (ruler && slot) await page.mouse.click(ruler.x + (282.5 * (slot.width + 1)) / 60, ruler.y + 8);
  }
  await page.mouse.move(width / 2, 2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(docs, `${name}.png`) });
  console.log(`wrote docs/${name}.png`);
}
await browser.close();
await studio.close();
rmSync(scratch, { recursive: true, force: true });
