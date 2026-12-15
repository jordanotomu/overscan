import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseClip } from '../src/scene/validate.ts';
import type { Project, RenderJob } from '../src/studio/api.ts';
import { formatDocument } from '../src/studio/format.ts';
import { startStudio, type RunningStudio } from '../src/studio/server.ts';
import { tmp } from './helpers.ts';

const root = tmp('overscan-studio-');
const folder = path.join(root, 'project');
const file = path.join(folder, 'clip.json');
const doc = { version: 1, width: 216, height: 384, fps: 10, scenes: [{ type: 'title', duration: 1, text: 'Hello' }] };
let studio: RunningStudio;

beforeAll(async () => {
  mkdirSync(path.join(folder, 'assets'), { recursive: true });
  writeFileSync(file, JSON.stringify(doc));
  writeFileSync(path.join(root, 'secret.txt'), 'secret');
  writeFileSync(path.join(folder, 'load.csv'), 'time,gw\n2021,1\n');
  writeFileSync(path.join(folder, 'pairs.json'), '[[2021, 1], [2022, 2]]');
  const photo = new URL('../examples/assets/capitol.jpg', import.meta.url).pathname;
  copyFileSync(photo, path.join(folder, 'assets/capitol.jpg'));
  copyFileSync(photo, path.join(root, 'outside.jpg'));
  symlinkSync(path.join(root, 'outside.jpg'), path.join(folder, 'assets/link.jpg'));
  studio = await startStudio({ file, port: 0, workers: 2 });
});
afterAll(async () => {
  await studio.close();
  rmSync(root, { recursive: true, force: true });
});

interface Reply {
  status: number;
  text: string;
}

/** fetch() refuses to set Host and normalizes "..", so talk HTTP directly. */
function send(method: string, target: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const { hostname, port } = new URL(studio.url);
  return new Promise((resolve, reject) => {
    const req = request({ method, hostname, port, path: target, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => (text += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const project = async () => JSON.parse((await send('GET', '/api/project')).text) as Project;

describe('studio server', () => {
  it('listens on the loopback address', () => {
    expect(new URL(studio.url).hostname).toBe('127.0.0.1');
  });

  it('lists data files, but not scene files', async () => {
    expect((await project()).data.map((d) => d.src)).toEqual(['load.csv', 'pairs.json']);
  });

  it('serves the document and the images that really are in the folder', async () => {
    const p = await project();
    expect(p).toMatchObject({ name: 'clip.json', doc });
    expect(p.images.map(({ src, width, height }) => ({ src, width, height }))).toEqual([{ src: 'assets/capitol.jpg', width: 768, height: 1024 }]);
    expect((await send('GET', '/media/assets/capitol.jpg')).status).toBe(200);
  });

  it.each([
    ['dot segments', '/media/../../secret.txt'],
    ['encoded dot segments', '/media/%2e%2e/outside.jpg'],
    ['encoded slashes', '/media/..%2foutside.jpg'],
    ['an absolute path', `/media/${encodeURIComponent(path.join(root, 'outside.jpg'))}`],
    ['a symlink that leaves the folder', '/media/assets/link.jpg'],
    ['files that are not images', '/media/clip.json'],
    ['fonts by path', '/fonts/..%2f..%2fpackage.json'],
    ['a malformed escape', '/media/%ff%fe'],
  ])('refuses %s', async (_, target) => {
    const res = await send('GET', target);
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('secret');
  });

  it('saves, and notices when the file changed underneath', async () => {
    const { revision } = await project();
    const next = { ...doc, scenes: [{ type: 'title', duration: 1, text: 'Changed' }] };
    expect((await send('PUT', '/api/project', { doc: next, base: revision })).status).toBe(200);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(next);

    const stale = await send('PUT', '/api/project', { doc, base: revision });
    expect(stale.status).toBe(409);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(next);
  });

  it('never writes an invalid document', async () => {
    const { revision } = await project();
    const before = readFileSync(file, 'utf8');
    const res = await send('PUT', '/api/project', { doc: { scenes: [{ type: 'title', duration: -1, text: 'x' }] }, base: revision });
    expect(res.status).toBe(422);
    expect(res.text).toContain('scenes[0].duration');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses writes from other origins and requests for other hosts', async () => {
    const before = readFileSync(file, 'utf8');
    const body = { doc, base: (await project()).revision };
    const { host } = new URL(studio.url);
    expect((await send('PUT', '/api/project', body, { origin: 'https://example.com' })).status).toBe(403);
    expect((await send('PUT', '/api/project', body, { origin: 'http://localhost:9999' })).status).toBe(403);
    expect((await send('PUT', '/api/project', body, { origin: 'null' })).status).toBe(403);
    expect((await send('POST', '/api/render', {}, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await send('POST', '/api/render', {}, { 'content-type': 'text/plain' })).status).toBe(403);
    expect((await send('GET', '/api/project', undefined, { host: 'evil.example:80' })).status).toBe(403);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect((await send('PUT', '/api/project', body, { origin: `http://${host}` })).status).toBe(200);
  });

  const finish = async (id: string) => {
    for (let i = 0; i < 500; i++) {
      const job = JSON.parse((await send('GET', `/api/render/${id}`)).text) as RenderJob;
      if (!['queued', 'running'].includes(job.status)) return job;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the render never finished');
  };

  it('renders the saved file next to itself', async () => {
    const { id } = JSON.parse((await send('POST', '/api/render', {})).text) as RenderJob;
    expect(await finish(id)).toMatchObject({ status: 'done', frame: 10, total: 10, output: 'clip.mp4' });
    expect(existsSync(path.join(folder, 'clip.mp4'))).toBe(true);
    expect((await send('GET', `/api/render/${id}/output`, undefined, { range: 'bytes=4-7' })).text).toBe('ftyp');
  });

  it('keeps the previous MP4 when a render is cancelled', async () => {
    const { revision } = await project();
    const long = { ...doc, width: 1080, height: 1920, scenes: [{ type: 'title', duration: 60, text: 'Long', enter: 'mask' }] };
    await send('PUT', '/api/project', { doc: long, base: revision });
    const before = readFileSync(path.join(folder, 'clip.mp4'));
    const { id } = JSON.parse((await send('POST', '/api/render', {})).text) as RenderJob;
    await send('DELETE', `/api/render/${id}`);
    expect((await finish(id)).status).toBe('cancelled');
    expect(readFileSync(path.join(folder, 'clip.mp4')).equals(before)).toBe(true);
  });
});

describe('formatDocument', () => {
  it('keeps short rows on one line and survives a round trip', () => {
    const example = readFileSync(new URL('../examples/dc-no-car.json', import.meta.url), 'utf8');
    const text = formatDocument(JSON.parse(example));
    expect(JSON.parse(text)).toEqual(JSON.parse(example));
    expect(text).toContain('        { "label": "Museums", "value": "$0" },\n');
    expect(Math.max(...text.split('\n').map((l) => l.length))).toBeLessThanOrEqual(130);
    expect(() => parseClip(JSON.parse(text))).not.toThrow();
  });
});
