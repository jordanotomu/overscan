/**
 * Measures how smoothly the studio preview follows the pointer.
 *
 *   npm run build && node studio/test/measure-scrub.ts [scene.json] [--seconds 6] [--headed]
 *
 * Opens the studio in Chrome, drags the playhead back and forth across the
 * whole clip with real pointer input, and records every painted frame.
 */
import { chromium } from '@playwright/test';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { startStudio } from '../../src/studio/server.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { seconds: { type: 'string' }, headed: { type: 'boolean' } } });
const file = positionals[0] ?? 'examples/dc-no-car.json';
const seconds = Number(values.seconds ?? 6);

const studio = await startStudio({ file, port: 0 });
const browser = await chromium.launch({ channel: 'chrome', headless: !values.headed });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(studio.url);
await page.locator('.frame svg').waitFor();

await page.evaluate(() => {
  const log: { paints: number[]; refreshes: number[] } = { paints: [], refreshes: [] };
  Object.assign(window, { log });
  const host = document.querySelector('.frame') as HTMLElement;
  let shown = host.dataset['frame'];
  const tick = (now: number) => {
    log.refreshes.push(now);
    if (host.dataset['frame'] !== shown) {
      shown = host.dataset['frame'];
      log.paints.push(now);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const ruler = await page.locator('.ruler').boundingBox();
if (!ruler) throw new Error('no ruler');
const span = ruler.width - 48;
await page.mouse.move(ruler.x + 2, ruler.y + 8);
await page.mouse.down();
const start = performance.now();
while (performance.now() - start < seconds * 1000) {
  const t = (performance.now() - start) / 1500; // one pass across the clip every 1.5 s
  const x = Math.abs(((t + 1) % 2) - 1);
  await page.mouse.move(ruler.x + 2 + x * (span - 4), ruler.y + 8);
}
await page.mouse.up();

const { paints, refreshes } = await page.evaluate(() => (window as unknown as { log: { paints: number[]; refreshes: number[] } }).log);
const version = browser.version();
await browser.close();
await studio.close();

const gaps = paints.slice(1).map((t, i) => t - (paints[i] ?? t));
const sorted = gaps.toSorted((a, b) => a - b);
const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
const length = ((paints[paints.length - 1] ?? 0) - (paints[0] ?? 0)) / 1000;
const refresh = (refreshes.length - 1) / (((refreshes[refreshes.length - 1] ?? 0) - (refreshes[0] ?? 0)) / 1000);

console.log(`# scrubbing ${file}, ${cpus()[0]?.model ?? 'unknown CPU'}, Chrome ${version}${values.headed ? '' : ' (headless)'}`);
console.log(`previews painted   ${paints.length} in ${length.toFixed(1)} s = ${(gaps.length / length).toFixed(1)} per second (screen refreshes ${refresh.toFixed(1)})`);
console.log(`time between them  median ${at(0.5).toFixed(1)} ms, 95th percentile ${at(0.95).toFixed(1)} ms, longest ${at(1).toFixed(1)} ms`);
console.log(`slower than 30 fps ${gaps.filter((g) => g > 34).length} of ${gaps.length}`);
