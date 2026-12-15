import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { example, expect, repo, test } from './fixtures.ts';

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
  for (const kind of ['Title', 'Picture', 'Chat', 'List']) {
    await page.locator('.scenes').getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: kind }).click();
    await expect(page.locator('.scenes [aria-current="true"]')).toContainText(kind);
    await expect(page.getByRole('button', { name: /problem/ })).toHaveCount(0);
  }
  await expect(page.locator('.scenes .scene')).toHaveCount(9);
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(page.getByLabel('Row 3', { exact: true }).first()).toBeVisible();
  await page.locator('.scenes [aria-current="true"]').click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect(page.locator('.scenes .scene')).toHaveCount(10);
  for (let i = 0; i < 10; i++) await page.keyboard.press('Delete');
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
