import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ClipDocument } from '../src/scene/schema.ts';
import { formatPath, parseClip, SceneValidationError, validateClip } from '../src/scene/validate.ts';

const minimal = { scenes: [{ type: 'caption', duration: 2, text: 'hello' }] };

describe('scene validation', () => {
  it('applies document and scene defaults', () => {
    const clip = parseClip(minimal);
    expect(clip).toMatchObject({ version: 1, width: 1080, height: 1920, fps: 30, background: '#000000' });
    const scene = clip.scenes[0];
    expect(scene).toMatchObject({ type: 'caption', easing: 'easeOutCubic', animation: 'rise', weight: 800, align: 'center' });
  });

  it('accepts every example scene file', () => {
    const dir = new URL('../examples/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const f of files) {
      const res = validateClip(JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
      expect(res.ok, `${f}: ${JSON.stringify(!res.ok && res.issues)}`).toBe(true);
    }
  });

  it('defaults chat duration to "auto" and fills message-level options lazily', () => {
    const clip = parseClip({
      scenes: [{ type: 'chat', contact: { name: 'Sam' }, messages: [{ from: 'them', text: 'hi' }, { timestamp: 'Today' }] }],
    });
    const chat = clip.scenes[0];
    expect(chat?.type === 'chat' && chat.duration).toBe('auto');
    expect(chat?.type === 'chat' && chat.theme).toBe('light');
  });

  it('reports precise JSON paths for nested errors', () => {
    const res = validateClip({
      scenes: [
        { type: 'caption', duration: 1, text: 'ok' },
        { type: 'chat', contact: { name: 'A' }, messages: [{ from: 'someone', text: 'x' }] },
      ],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    // The failed union reports the closest branch, naming the bad field.
    expect(res.issues).toContainEqual({ path: 'scenes[1].messages[0].from', message: expect.stringMatching(/"me"\|"them"/) as string });
  });

  it('rejects unknown scene types, bad colors, bad easings and unknown keys', () => {
    const cases: [unknown, string][] = [
      [{ scenes: [{ type: 'video', duration: 1 }] }, 'scenes[0].type'],
      [{ scenes: [{ ...minimal.scenes[0], color: 'blurple' }] }, 'scenes[0].color'],
      [{ scenes: [{ ...minimal.scenes[0], easing: 'bouncy' }] }, 'scenes[0].easing'],
      [{ scenes: [{ ...minimal.scenes[0], easing: 'cubic-bezier(2, 0, 1, 1)' }] }, 'scenes[0].easing'],
      [{ scenes: [{ ...minimal.scenes[0], durration: 3 }] }, 'scenes[0]'],
      [{ width: 1081, scenes: minimal.scenes }, 'width'],
      [{ scenes: [] }, 'scenes'],
    ];
    for (const [input, path] of cases) {
      const res = validateClip(input);
      expect(res.ok, JSON.stringify(input)).toBe(false);
      if (!res.ok) expect(res.issues.map((i) => i.path)).toContain(path);
    }
  });

  it('accepts cubic-bezier easings and gradient backgrounds', () => {
    const clip = parseClip({
      scenes: [{ type: 'caption', duration: 1, text: 'x', easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', background: { from: '#000', to: '#fff' } }],
    });
    expect(clip.scenes[0]).toMatchObject({ background: { from: '#000', to: '#fff', angle: 135 } });
  });

  it('throws a readable SceneValidationError', () => {
    expect(() => parseClip({ scenes: [{ type: 'caption', duration: -1, text: '' }] }, 'demo.json')).toThrow(SceneValidationError);
    try {
      parseClip({ scenes: [{ type: 'caption', duration: -1, text: '' }] }, 'demo.json');
    } catch (e) {
      expect((e as Error).message).toMatch(/Invalid scene in demo\.json/);
      expect((e as Error).message).toMatch(/scenes\[0\]\.duration/);
    }
  });

  it('formats zod paths like JS accessors', () => {
    expect(formatPath(['scenes', 2, 'messages', 0, 'from'])).toBe('scenes[2].messages[0].from');
    expect(formatPath([])).toBe('');
  });

  it('exposes a JSON-schema-compatible zod schema', () => {
    expect(ClipDocument.safeParse(minimal).success).toBe(true);
  });
});
