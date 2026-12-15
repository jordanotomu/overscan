import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutClip, parseClip, renderFrameSvg } from '../src/core.ts';
import { compile } from './helpers.ts';

/** Every module reachable from `entry` through static imports, plus the bare specifiers they use. */
function importGraph(entry: URL): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (url: URL) => {
    if (files.has(url.href)) return;
    files.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const [statement, spec] of source.matchAll(/^(?:import|export)\b[^;]*?from '([^']+)'|^import '([^']+)'/gm)) {
      if (/^(?:import|export) type/.test(statement)) continue;
      const target = spec ?? /'([^']+)'/.exec(statement)?.[1] ?? '';
      if (target.startsWith('.')) visit(new URL(target, url));
      else packages.add(target);
    }
  };
  visit(entry);
  return { files, packages };
}

describe('engine core', () => {
  it('reaches no Node module, so it can run in a browser', () => {
    const { files, packages } = importGraph(new URL('../src/core.ts', import.meta.url));
    expect(files.size).toBeGreaterThan(10);
    expect([...packages].filter((p) => p.startsWith('node:'))).toEqual([]);
    expect([...packages].sort()).toEqual(['opentype.js', 'zod']);
  });

  it('lays out a clip synchronously to the same frames the Node path produces', async () => {
    const doc = {
      scenes: [
        { type: 'caption', duration: 1, text: 'same frame' },
        { type: 'image', duration: 1, src: 'assets/arcade.jpg' },
        { type: 'chart', duration: 1, data: '../test/fixtures/data/week.csv', camera: [{ at: 0, time: '2024-01-03', span: 72 }] },
      ],
    };
    const node = await compile(doc);
    const core = layoutClip(parseClip(doc), { image: () => ({ href: '/media/arcade.jpg', width: 576, height: 1024 }), data: () => readFileSync(new URL('fixtures/data/week.csv', import.meta.url), 'utf8') });
    expect(renderFrameSvg(core, 10)).toBe(renderFrameSvg(node, 10));
    expect(renderFrameSvg(core, 70)).toBe(renderFrameSvg(node, 70));
    expect(renderFrameSvg(core, 40)).toContain('href="/media/arcade.jpg"');
  });
});
