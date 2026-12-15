import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { blackout, example, expect, repo, test } from './fixtures.ts';

const scene = (page: Page, n: number) => page.locator('.scenes .scene').nth(n - 1);
const field = (page: Page, label: string) => page.locator('.inspector').getByLabel(label, { exact: true });
const frame = async (page: Page) => Number(await page.locator('.frame').getAttribute('data-frame'));
/** A short stand-in for what the preview shows, read after the next paint. */
const picture = (page: Page) =>
  page.locator('.frame').evaluate(async (el) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(el.innerHTML));
    return [...new Uint8Array(digest)].map((b) => b.toString(16)).join('');
  });
const readout = (page: Page) => page.locator('.timeline .readout');

function must<T>(value: T | null): T {
  if (value === null) throw new Error('not on the page');
  return value;
}

async function drag(page: Page, from: { x: number; y: number }, dx: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y);
  await page.mouse.up();
}
const center = async (page: Page, selector: string, n: number) => {
  const box = must(await page.locator(selector).nth(n).boundingBox());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width };
};

test('opens a clip and lists its scenes', async ({ page, studio }) => {
  expect(studio.url).toContain('127.0.0.1');
  await expect(page).toHaveTitle('clip.json');
  await expect(page.locator('.scenes .scene')).toHaveCount(5);
  await expect(page.locator('.thumb svg')).toHaveCount(5);
  await expect(readout(page)).toContainText('of 450, 30 fps');
  await expect(page.getByText('Saved')).toBeVisible();
});

test('edits, undoes, redoes and saves', async ({ page, studio }) => {
  const before = await picture(page);
  await field(page, 'Line').fill('Three\ndays');
  await expect.poll(() => picture(page)).not.toBe(before);
  await expect(scene(page, 1)).toContainText('Three days');
  await field(page, 'Anchor').selectOption('top');

  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'Anchor')).toHaveValue('bottom');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => picture(page)).toBe(before);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(field(page, 'Anchor')).toHaveValue('top');

  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Saved')).toBeVisible();
  expect(studio.read().scenes[0]).toMatchObject({ text: 'Three\ndays', anchor: 'top' });
});

test('shows problems on the field that caused them and will not save them', async ({ page, studio }) => {
  await scene(page, 4).click();
  const frameBefore = await picture(page);
  await field(page, 'Height').fill('95');
  const row = page.locator('[data-path="scenes[3].window.size"]');
  await expect(row.locator('.problem')).toHaveText('Can’t be more than 90');
  await expect(field(page, 'Height')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Render MP4' })).toBeDisabled();
  expect(await picture(page)).toBe(frameBefore);

  // The summary leads back to the field from another scene.
  await scene(page, 1).click();
  await page.getByRole('button', { name: '1 problem' }).click();
  await expect(field(page, 'Height')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+s');
  expect(studio.read()).toEqual(example());

  await field(page, 'Height').fill('50');
  await expect(row.locator('.problem')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  expect(studio.read().scenes[3]).toMatchObject({ window: { edge: 'bottom', size: 0.5 } });
});

test('warns about characters the fonts cannot draw', async ({ page, studio }) => {
  expect(studio).toBeTruthy();
  await field(page, 'Line').fill('Hi 👋');
  await expect(page.locator('[data-path="scenes[0].text"] .problem')).toContainText('no glyph for 👋');
  await expect(page.getByRole('button', { name: 'Render MP4' })).toBeEnabled();
});

test('has full keyboard control of the playhead', async ({ page, studio }) => {
  expect(studio).toBeTruthy();
  await page.keyboard.press('Home');
  await expect.poll(() => frame(page)).toBe(0);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => frame(page)).toBe(11);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => frame(page)).toBe(10);

  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' }).first()).toBeVisible();
  await expect.poll(() => frame(page)).toBeGreaterThan(20);
  await page.keyboard.press('Space');
  await page.waitForTimeout(50); // let the last paint land
  const stopped = await frame(page);
  await page.waitForTimeout(150);
  expect(await frame(page)).toBe(stopped);

  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await expect(readout(page)).toContainText('2x');
  await page.keyboard.press('j');
  await expect(readout(page)).toContainText('-1x');
  await page.keyboard.press('k');
  await expect(page.getByRole('button', { name: 'Play', exact: true }).first()).toBeVisible();

  await page.keyboard.press('End');
  await expect.poll(() => frame(page)).toBe(449);
  await expect(scene(page, 5)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(scene(page, 4)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press(']');
  await expect(field(page, 'Length')).toHaveValue('76');
});

test('scrubs, trims, reorders and retimes on the timeline', async ({ page, studio }) => {
  // A clip is drawn one pixel short, for the seam.
  const perFrame = ((await center(page, '.clip-slot', 0)).width + 1) / 60;

  const ruler = must(await page.locator('.ruler').boundingBox());
  await page.mouse.click(ruler.x + perFrame * 100.5, ruler.y + 8);
  await expect.poll(() => frame(page)).toBe(100);
  await expect(scene(page, 2)).toHaveAttribute('aria-current', 'true');

  const trim = await center(page, '.trim', 0);
  await drag(page, trim, perFrame * 30);
  await expect(scene(page, 1)).toContainText(/(89|90|91)$/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(scene(page, 1)).toContainText(/60$/); // the whole drag is one undo step

  const first = await center(page, '.scene-clip', 0);
  await drag(page, first, perFrame * 140);
  await expect(scene(page, 2)).toContainText('Two days in D.C.');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(scene(page, 1)).toContainText('Two days in D.C.');

  const message = await center(page, '.message-clip', 1);
  await drag(page, message, perFrame * 10);
  await expect(field(page, 'Waits')).toHaveValue(/^(39|40|41)$/);

  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Saved')).toBeVisible();
  const chat = studio.read().scenes[2] as { messages: { delay: number }[] };
  expect(chat.messages[1]?.delay).toBeCloseTo(40 / 30, 1);
});

test('adds, duplicates and deletes scenes of every kind', async ({ page, studio }) => {
  for (const kind of ['Chart', 'Title', 'Picture', 'Chat', 'List']) {
    await page.locator('.scenes').getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: kind, exact: true }).click();
    await expect(page.locator('.scenes [aria-current="true"]')).toContainText(kind);
    await expect(page.getByRole('button', { name: /problem/ })).toHaveCount(0);
  }
  await expect(page.locator('.scenes .scene')).toHaveCount(10);
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(page.getByLabel('Row 3', { exact: true }).first()).toBeVisible();
  await page.locator('.scenes [aria-current="true"]').click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(page.locator('.scenes .scene')).toHaveCount(11);
  for (let i = 0; i < 11; i++) await page.keyboard.press('Delete');
  await expect(page.getByText('No scenes yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Render MP4' })).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.scenes .scene')).toHaveCount(1);
  expect(studio.read().scenes).toHaveLength(5);
});

test('does not overwrite a file that changed on disk', async ({ page, studio }) => {
  await field(page, 'Line').fill('Mine');
  const theirs = example();
  (theirs.scenes[0] as { text: string }).text = 'Theirs';
  studio.write(theirs);
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('changed on disk')).toBeVisible();
  expect(studio.read().scenes[0]?.['text']).toBe('Theirs');
  await page.getByRole('button', { name: 'Overwrite it' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  expect(studio.read().scenes[0]?.['text']).toBe('Mine');
});

test('renders exactly what the command line renders', async ({ page, studio }) => {
  await field(page, 'Line').fill('Made in\nthe studio');
  await scene(page, 5).click();
  await field(page, 'Length').fill('40');
  await page.getByRole('button', { name: 'Render MP4' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open clip.mp4' })).toBeVisible({ timeout: 30_000 });

  const viaCli = path.join(studio.folder, 'cli.mp4');
  execFileSync(process.execPath, [path.join(repo, 'src/cli.ts'), 'render', studio.file, '-o', viaCli, '--no-cache', '--quiet']);
  const md5 = (file: string) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-f', 'framemd5', '-']).toString();
  const frames = md5(path.join(studio.folder, 'clip.mp4'));
  expect(frames.split('\n').filter((l) => l && !l.startsWith('#'))).toHaveLength(370);
  expect(frames).toBe(md5(viaCli));
});

test('cancels a render and keeps the last one', async ({ page, studio }) => {
  const output = path.join(studio.folder, 'clip.mp4');
  writeFileSync(output, 'earlier render');
  await page.getByRole('button', { name: 'Render MP4' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Render MP4' })).toBeVisible();
  expect(existsSync(output) && readFileSync(output, 'utf8')).toBe('earlier render');
});

test('menus work from the keyboard', async ({ page, studio }) => {
  expect(studio).toBeTruthy();
  await page.getByRole('button', { name: 'File' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Reload from disk' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menuitem', { name: 'Clip settings' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field(page, 'Rate')).toHaveValue('30');
  await page.getByRole('button', { name: 'View' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View' })).toBeFocused();
});

test.describe('charts', () => {
  test.use({ doc: [blackout(), { option: true }] });
  interface Chart {
    camera: { at: number; time: string }[];
    captions: { time: string; text: string; delay?: number }[];
  }
  const chart = (studio: { read: () => { scenes: unknown[] } }) => studio.read().scenes[0] as Chart;
  const perFrame = async (page: Page) => ((await center(page, '.clip-slot', 0)).width + 1) / 780;

  test('drags camera moves and captions, and keeps captions on their data', async ({ page, studio }) => {
    const before = chart(studio);
    const px = await perFrame(page);
    const move = must(await page.locator('.camera-clip').nth(2).boundingBox());
    await drag(page, { x: move.x + 5, y: move.y + 8 }, px * 30);
    await expect(field(page, 'By frame')).toHaveValue(/^27[567]$/);

    // Past its neighbor: it stops one frame short.
    const second = must(await page.locator('.camera-clip').nth(1).boundingBox());
    await drag(page, { x: second.x + 5, y: second.y + 8 }, px * 400);
    await expect(field(page, 'By frame')).toHaveValue(/^27[456]$/);
    await page.keyboard.press('ControlOrMeta+z');

    const caption = must(await page.locator('.text-clip').nth(3).boundingBox());
    await drag(page, { x: caption.x + 5, y: caption.y + 8 }, px * 15);
    // The last caption sits where the line has stopped, so dragging it changes how long it waits.
    const last = must(await page.locator('.text-clip').nth(5).boundingBox());
    await drag(page, { x: last.x + 5, y: last.y + 8 }, px * 15);
    await expect(field(page, 'Waits')).toHaveValue(/^13[456]$/);

    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByText('Saved')).toBeVisible();
    const after = chart(studio);
    expect(after.camera[2]?.at).toBeCloseTo(9.2, 1);
    expect(after.camera[2]?.time).toBe(before.camera[2]?.time);
    expect(Date.parse(after.captions[3]?.time ?? '')).toBeGreaterThan(Date.parse(before.captions[3]?.time ?? ''));
    expect(after.captions[5]?.time).toBe(before.captions[5]?.time);
  });

  test('adds and removes a caption and a camera move at the playhead', async ({ page, studio }) => {
    const ruler = must(await page.locator('.ruler').boundingBox());
    const px = await perFrame(page);
    await page.mouse.click(ruler.x + px * 420.5, ruler.y + 8);
    const before = await picture(page);
    await page.getByRole('button', { name: 'Add move at playhead' }).click();
    await expect(page.locator('.camera-clip')).toHaveCount(7);
    await expect(field(page, 'By frame')).toHaveValue('420');
    await page.locator('.camera-clip[aria-current="true"]').click();
    await page.keyboard.press('Delete');
    await expect(page.locator('.camera-clip')).toHaveCount(6);
    await expect(scene(page, 1)).toBeVisible();
    await expect.poll(() => picture(page)).toBe(before);

    await page.getByRole('button', { name: 'Add caption at playhead' }).click();
    await page.locator('.item.open textarea').fill('Still off');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByText('Saved')).toBeVisible();
    expect(chart(studio).captions[6]).toMatchObject({ text: 'Still off' });
  });

  test('shows problems with the data and the times on their own fields', async ({ page, studio }) => {
    expect(studio).toBeTruthy();
    await page.locator('.camera-clip').nth(1).click();
    await page.locator('.item.open').getByLabel('Gets to').fill('2021-03-01T00:00');
    await expect(page.locator('[data-path="scenes[0].camera[1].time"] .problem')).toContainText('Outside the data');
    await expect(page.getByRole('button', { name: 'Render MP4' })).toBeDisabled();
    await page.keyboard.press('ControlOrMeta+z');
    await field(page, 'File').selectOption('data/eclipse-2024.csv');
    await page.getByRole('button', { name: /^\d+ problem/ }).click();
    await expect(page.locator('.inspector :focus')).toHaveAttribute('aria-invalid', 'true');
    await field(page, 'File').selectOption('data/blackout-2021.csv');
    await expect(page.getByRole('button', { name: /^\d+ problem/ })).toHaveCount(0);
    expect(await audit(page)).toEqual([]);
  });
});

const audit = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
};

test('has no serious accessibility problems on any scene, menu or problem', async ({ page, studio }) => {
  for (let n = 1; n <= 5; n++) {
    await scene(page, n).click();
    expect(await audit(page), `scene ${n}`).toEqual([]);
  }
  await page.getByRole('button', { name: 'Scene', exact: true }).click();
  expect(await audit(page), 'menu').toEqual([]);
  await page.keyboard.press('Escape');
  await scene(page, 3).click();
  await page.locator('.item textarea').first().fill('');
  expect(await audit(page), 'problem').toEqual([]);
  await page.goto(`${studio.url}/kit.html`);
  expect(await audit(page), 'kit').toEqual([]);
});

test.describe('narrow', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('keeps the preview, the transport and the scenes', async ({ page, studio }) => {
    expect(studio).toBeTruthy();
    await expect(page.locator('.inspector')).toBeHidden();
    await expect(page.locator('.timeline')).toBeHidden();
    await scene(page, 4).click();
    const slider = page.getByRole('slider', { name: 'Playhead' });
    await slider.fill('100');
    await expect.poll(() => frame(page)).toBe(100);
    await expect(scene(page, 2)).toHaveAttribute('aria-current', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await audit(page)).toEqual([]);
  });
});
