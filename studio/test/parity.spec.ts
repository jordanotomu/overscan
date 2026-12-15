import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compileClip } from '../../src/compile.ts';
import { renderFrameSvg } from '../../src/render/frame.ts';
import { rasterize } from '../../src/render/rasterize.ts';
import { parseClip } from '../../src/scene/validate.ts';
import { expect, test } from './fixtures.ts';

const contact = { name: 'Maya', status: 'online' };
const messages = [
  { from: 'them', text: 'did you book it?', delay: 0.1 },
  { from: 'me', text: 'booked. window seat', delay: 0.1, receipt: 'Read 11:09' },
];

/** One scene of each kind, and the frame (from the scene's start) to compare. */
const chart = {
  type: 'chart',
  duration: 1,
  data: 'data/blackout-2021.csv',
  timeZone: 'America/Chicago',
  title: 'Electricity use in Texas',
  source: 'ERCOT',
  unit: 'GW',
  reference: { value: 69.692, label: 'Sunday' },
  captions: [{ time: '2021-02-15T00:00', text: 'A caption' }],
  camera: [
    { at: 0, time: '2021-02-15T00:00', span: 20 },
    { at: 1, time: '2021-02-16T00:00', span: 60, head: 0.9 },
  ],
};
const KINDS: { name: string; at: number; scene: Record<string, unknown> }[] = [
  { name: 'chart', at: 14, scene: chart },
  { name: 'chart, words inside', at: 14, scene: { ...chart, layout: 'inside', field: '#000000', color: '#FFC61A', ink: '#FFFFFF' } },
  { name: 'chart, line', at: 14, scene: { ...chart, mark: 'line' } },
  { name: 'title', at: 29, scene: { type: 'title', duration: 1, text: 'Two\ndays in\nD.C.' } },
  { name: 'title behind its mask', at: 2, scene: { type: 'title', duration: 1, text: 'Two\ndays', enter: 'mask' } },
  { name: 'picture', at: 15, scene: { type: 'image', duration: 1, src: 'assets/arcade.jpg', dim: 0.2, caption: { text: 'Union Station' }, kenBurns: { from: {}, to: { scale: 1.2 } } } },
  { name: 'windowed picture', at: 15, scene: { type: 'image', duration: 1, src: 'assets/capitol.jpg', palette: 'pink-green', window: { edge: 'bottom', size: 0.6 }, caption: { text: 'Six\nmiles' } } },
  { name: 'chat blocks', at: 29, scene: { type: 'chat', duration: 1, contact, messages } },
  { name: 'chat phone', at: 29, scene: { type: 'chat', duration: 1, skin: 'phone', contact, messages: messages.map((m) => ({ ...m, typing: 0 })) } },
  { name: 'list', at: 29, scene: { type: 'list', duration: 1, title: 'Cost', rows: [{ label: 'Metro', value: '$26' }, { label: 'Museums', value: '$0' }] } },
  { name: 'caption card', at: 29, scene: { type: 'caption', duration: 1, text: 'Worth it', background: { from: '#0E4F38', to: '#141414' } } },
];

test.use({
  doc: { scenes: KINDS.map((k) => k.scene) },
  viewport: { width: 1900, height: 2400 },
  launchOptions: { args: ['--force-color-profile=srgb'] },
});

test('the preview is the exported frame, for every kind of scene', async ({ page, studio }) => {
  const clip = await compileClip(parseClip({ scenes: KINDS.map((k) => k.scene) }), { baseDir: studio.folder });
  const dir = mkdtempSync(path.join(tmpdir(), 'overscan-parity-'));
  await page.getByRole('button', { name: 'View' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Preview at 100%' }).click();
  await page.keyboard.press('g'); // guides off

  for (const [i, { name, at }] of KINDS.entries()) {
    const frame = i * 30 + at;
    const ruler = page.locator('.ruler');
    const perFrame = (((await page.locator('.clip-slot').first().boundingBox())?.width ?? 0) + 1) / 30; // drawn 1px short, for the seam
    await ruler.click({ position: { x: (frame + 0.6) * perFrame, y: 6 } });
    await expect(page.locator('.frame')).toHaveAttribute('data-frame', String(frame));

    // First, the same document: element for element, apart from where photos are loaded from.
    const exported = renderFrameSvg(clip, frame, { idPrefix: 'v-' });
    const same = await page.locator('.frame').evaluate((host, svg) => {
      const strip = (root: Element) => {
        for (const image of root.querySelectorAll('image')) image.setAttribute('href', image.getAttribute('href')?.split(/[/?]/).find((s) => s.endsWith('.jpg')) ?? '');
        return root;
      };
      const parser = document.createElement('template');
      parser.innerHTML = svg;
      const shown = host.firstElementChild?.cloneNode(true) as Element;
      return strip(shown).isEqualNode(strip(parser.content.firstElementChild as Element));
    }, exported);
    expect(same, `${name}: same markup`).toBe(true);

    // Then the same picture: Chrome's pixels against resvg's.
    const shot = path.join(dir, `${i}.png`);
    await page.locator('.viewer-frame').screenshot({ path: shot });
    const chrome = rasterize(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><image href="${shot}" width="1080" height="1920" image-rendering="optimizeSpeed"/></svg>`).pixels;
    const resvg = rasterize(renderFrameSvg(clip, frame)).pixels;
    expect(chrome.length).toBe(resvg.length);
    let sum = 0;
    let off = 0;
    for (let p = 0; p < resvg.length; p += 4) {
      let worst = 0;
      for (let c = p; c < p + 3; c++) {
        const d = Math.abs((chrome[c] ?? 0) - (resvg[c] ?? 0));
        sum += d;
        worst = Math.max(worst, d);
      }
      if (worst > 32) off++;
    }
    const mean = sum / ((resvg.length / 4) * 3);
    const share = (off / (resvg.length / 4)) * 100;
    console.log(`${name.padEnd(24)} mean difference ${mean.toFixed(3)} of 255, ${share.toFixed(3)}% of pixels off by more than 32`);
    expect(mean, `${name}: mean difference`).toBeLessThan(1.5);
    expect(share, `${name}: pixels that differ`).toBeLessThan(0.5);
  }
  rmSync(dir, { recursive: true, force: true });
});
