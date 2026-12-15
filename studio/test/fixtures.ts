import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../../', import.meta.url));

export interface Studio {
  url: string;
  folder: string;
  file: string;
  read: () => { scenes: Record<string, unknown>[] };
  write: (doc: unknown) => void;
}

/** Start `overscan studio` on a copy of a clip, the way a person would. */
async function start(doc: unknown): Promise<Studio & { stop: () => Promise<void> }> {
  const folder = mkdtempSync(path.join(tmpdir(), 'overscan-e2e-'));
  mkdirSync(path.join(folder, 'assets'));
  cpSync(path.join(repo, 'test/fixtures/assets'), path.join(folder, 'assets'), { recursive: true });
  cpSync(path.join(repo, 'examples/data'), path.join(folder, 'data'), { recursive: true });
  const file = path.join(folder, 'clip.json');
  const write = (value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));
  write(doc);
  const child = spawn(process.execPath, [path.join(repo, 'src/cli.ts'), 'studio', file, '--port', '0', '--no-cache'], { cwd: folder });
  let log = '';
  const url = await new Promise<string>((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      log += chunk.toString();
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(log);
      if (match) resolve(match[0]);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', () => reject(new Error(`the studio did not start: ${log}`)));
  });
  return {
    url,
    folder,
    file,
    write,
    read: () => JSON.parse(readFileSync(file, 'utf8')) as { scenes: Record<string, unknown>[] },
    stop: async () => {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await gone;
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

export const example = (): { scenes: Record<string, unknown>[] } =>
  JSON.parse(readFileSync(path.join(repo, 'test/fixtures/scenes.json'), 'utf8')) as { scenes: Record<string, unknown>[] };

/** `studio` is a running server; the page is already open on it. Any console error fails the test. */
export const test = base.extend<{ doc: unknown; studio: Studio }>({
  doc: [example(), { option: true }],
  studio: async ({ doc, page }, use) => {
    const studio = await start(doc);
    const errors: string[] = [];
    page.on('console', (m) => {
      // A refused save is reported by the browser as a failed request; the studio shows it as a notice.
      if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(studio.url);
    await expect(page.locator('.frame svg')).toBeVisible();
    await use(studio);
    await studio.stop();
    expect(errors).toEqual([]);
  },
});

export { expect };

export const blackout = (): { scenes: Record<string, unknown>[] } =>
  JSON.parse(readFileSync(path.join(repo, 'examples/blackout.json'), 'utf8')) as { scenes: Record<string, unknown>[] };
