import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frameGrid } from '../src/design/frame.ts';
import { contrast, PAIRING_NAMES, PAIRINGS } from '../src/design/palette.ts';
import { layoutClip } from '../src/layout.ts';
import { frameLayers, renderFrameSvg } from '../src/render/frame.ts';
import { lintClip } from '../src/scene/lint.ts';
import { parseClip } from '../src/scene/validate.ts';
import type { BlocksLayout, SpeakerBlock } from '../src/scenes/chat/blocks.ts';
import type { ImageLayout } from '../src/scenes/image.ts';
import type { ListLayout } from '../src/scenes/list.ts';
import type { TitleLayout } from '../src/scenes/title.ts';

const compile = (...scenes: unknown[]) =>
  layoutClip(parseClip({ scenes }), { image: (src) => ({ href: src, width: 768, height: 1024 }) });
// The caller names the layout it expects back.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
const layoutOf = <T>(scene: unknown) => compile(scene).scenes[0]?.layout as T;
const grid = frameGrid(1080, 1920);

describe('palette', () => {
  it('has the default pair and at least three more, all 4.5:1 or better', () => {
    expect(PAIRINGS['green-pink']).toEqual({ field: '#0E4F38', color: '#F4B8C0' });
    expect(PAIRING_NAMES.length).toBeGreaterThanOrEqual(8);
    for (const [name, { field, color }] of Object.entries(PAIRINGS)) {
      expect(contrast(field, color), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('title', () => {
  it('stands the last baseline on the bottom margin, or hangs the capitals from the top one', () => {
    const low = layoutOf<TitleLayout>({ type: 'title', duration: 1, text: 'One\nTwo' });
    expect(low.mainY + low.main.height).toBeCloseTo(1680);
    const high = layoutOf<TitleLayout>({ type: 'title', duration: 1, text: 'One\nTwo', anchor: 'top', note: 'Later' });
    expect(high.mainY).toBe(240);
    expect(high.noteY + (high.note?.height ?? 0)).toBeCloseTo(1680);
  });

  it('appears on the cut by default and takes at most 6 frames per line with a mask', () => {
    const clip = (enter: string) => compile({ type: 'title', duration: 1, text: 'One\nTwo', enter });
    const cut = clip('cut');
    expect(renderFrameSvg(cut, 0)).toBe(renderFrameSvg(cut, 20));
    const mask = clip('mask');
    expect(renderFrameSvg(mask, 0)).toContain('clipPath');
    expect(renderFrameSvg(mask, 6)).toBe(renderFrameSvg(mask, 20));
  });
});

describe('list', () => {
  const rows = [
    { label: 'Metro, 2 days', value: '$26' },
    { label: 'Museums', value: '$0' },
  ];

  it('stands the last row on the bottom margin in one shared size', () => {
    const list = layoutOf<ListLayout>({ type: 'list', duration: 1, title: 'Cost', rows });
    const last = list.rows[1];
    expect((last?.textY ?? 0) + (last?.label.height ?? 0)).toBeCloseTo(grid.bottom);
    expect(new Set(list.rows.map((r) => r.label.size)).size).toBe(1);
  });

  it('shrinks to fit many rows under the title', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ label: `Row ${i}`, value: `${i}` }));
    const list = layoutOf<ListLayout>({ type: 'list', duration: 1, title: 'A title\nof two lines', rows: many });
    expect(list.fits).toBe(true);
    expect(list.rows[0]?.y).toBeGreaterThan(grid.top + (list.title?.height ?? 0));
  });

  it('reveals rows one at a time', () => {
    const clip = compile({ type: 'list', duration: 3, rows, reveal: 'rows', interval: 0.5 });
    const rules = (frame: number) => renderFrameSvg(clip, frame).split('<rect').length - 3; // background and field
    expect([rules(0), rules(14), rules(15), rules(30)]).toEqual([0, 0, 1, 2]);
  });
});

describe('image', () => {
  const image = (extra: object) => ({ type: 'image', duration: 1, src: 'a.jpg', ...extra });

  it('windows the picture and puts the type in the field that is left', () => {
    const low = layoutOf<ImageLayout>(image({ window: { edge: 'bottom', size: 0.6 }, caption: { text: 'Six\nmiles' } }));
    expect(low.window).toEqual({ x: 0, y: 768, width: 1080, height: 1152 });
    expect(low.captionY).toBe(240);
    expect(low.caption?.face).toBe('display');
    expect(low.captionY + (low.caption?.height ?? 0)).toBeLessThan(768);
    const high = layoutOf<ImageLayout>(image({ window: { edge: 'top', size: 0.5 }, caption: { text: 'Six' } }));
    expect(high.window.y).toBe(0);
    expect(high.captionY + (high.caption?.height ?? 0)).toBeCloseTo(1680);
  });

  it('never shows an edge of the photo inside its window', () => {
    const clip = compile(
      image({ window: { edge: 'bottom', size: 0.4 }, kenBurns: { from: { scale: 1, x: 0, y: 0 }, to: { scale: 1.4, x: 1, y: 1 } } }),
    );
    for (let f = 0; f < clip.totalFrames; f++) {
      const { placed, window } = frameLayers(clip, f)?.picture ?? expect.fail('no picture');
      expect(placed.x).toBeLessThanOrEqual(window.x);
      expect(placed.y).toBeLessThanOrEqual(window.y);
      expect(placed.x + placed.width).toBeGreaterThanOrEqual(window.x + window.width - 1e-6);
      expect(placed.y + placed.height).toBeGreaterThanOrEqual(window.y + window.height - 1e-6);
    }
  });

  it('holds still unless the scene asks for a move', () => {
    const clip = compile(image({}));
    expect(renderFrameSvg(clip, 0)).toBe(renderFrameSvg(clip, 25));
  });
});

describe('chat blocks', () => {
  const chat = (messages: unknown[], extra = {}) => ({ type: 'chat', contact: { name: 'Maya' }, me: 'Jordan', messages, ...extra });
  const blocks = (l: BlocksLayout) => l.items.filter((i): i is SpeakerBlock => i.kind === 'block');

  it('is the default skin, full width, and names a speaker once per run', () => {
    const layout = layoutOf<BlocksLayout>(
      chat([
        { from: 'them', text: 'one' },
        { from: 'them', text: 'two' },
        { from: 'them', name: 'Dev', text: 'three' },
        { from: 'me', text: 'four' },
      ]),
    );
    expect(layout.skin).toBe('blocks');
    expect(blocks(layout).map((b) => b.name)).toEqual(['Maya', undefined, 'Dev', 'Jordan']);
  });

  it('stacks blocks on whole pixels without gaps', () => {
    const items = layoutOf<BlocksLayout>(chat([{ from: 'them', text: 'a' }, { timestamp: 'Later' }, { from: 'me', text: 'b' }])).items;
    for (const [i, item] of items.entries()) {
      expect(Number.isInteger(item.y)).toBe(true);
      const prev = items[i - 1];
      if (prev) expect(item.y).toBe(prev.y + prev.height);
    }
  });

  it('keeps the newest block above the bottom margin once the stack is full', () => {
    const layout = layoutOf<BlocksLayout>(chat(Array.from({ length: 14 }, (_, i) => ({ from: i % 2 ? 'me' : 'them', text: `m${i}` }))));
    const last = layout.items[layout.items.length - 1];
    const offset = layout.scroll[layout.scroll.length - 1]?.offset ?? 0;
    expect((last?.y ?? 0) + (last?.height ?? 0) - offset).toBeCloseTo(grid.bottom - grid.top);
  });

  it('keeps the phone skin as an option', () => {
    expect(layoutOf<{ skin: string }>(chat([{ from: 'me', text: 'hi' }], { skin: 'phone' })).skin).toBe('phone');
  });
});

describe('frame timing', () => {
  it('snaps cuts to whole frames, whatever the file rounds to', () => {
    const scenes = [0.042, 0.083, 0.5].map((duration) => ({ type: 'title', duration, text: 'x' }));
    const clip = layoutClip(parseClip({ fps: 24, scenes }), { image: () => expect.fail('no images') });
    expect(clip.timeline.entries.map((e) => Math.round(e.start * 24 * 1e6) / 1e6)).toEqual([0, 1, 3]);
    expect(clip.totalFrames).toBe(15);
  });
});

describe('scene files from version 0.1', () => {
  const dir = new URL('./fixtures/v1/', import.meta.url);
  it.each(readdirSync(dir))('%s still validates and draws every scene', (file) => {
    const doc = parseClip(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
    const clip = layoutClip(doc, { image: (src) => ({ href: src, width: 1600, height: 2400 }) });
    for (const { start, duration } of clip.timeline.entries) {
      expect(renderFrameSvg(clip, Math.floor((start + duration * 0.9) * clip.fps))).toMatch(/^<svg .*<\/svg>$/s);
    }
  });
});

describe('lintClip', () => {
  it('points at missing glyphs, weak contrast, overflow and late messages', () => {
    const issues = lintClip(
      compile(
        { type: 'title', duration: 1, text: 'Done 🎉', field: '#777777', color: '#888888' },
        { type: 'list', duration: 1, rows: [{ label: 'Tea ☕️' }], reveal: 'rows', interval: 2 },
        { type: 'chat', duration: 1, contact: { name: 'A' }, messages: [{ from: 'me', text: 'x', delay: 3 }] },
        { type: 'title', duration: 1, text: 'a\n'.repeat(40) },
      ),
    );
    expect(issues.map((i) => i.path)).toEqual([
      'scenes[0].text',
      'scenes[0].color',
      'scenes[1].rows[0].label',
      'scenes[1].rows[0]',
      'scenes[2].messages[0]',
      'scenes[3].text',
    ]);
    expect(issues[0]?.message).toContain('🎉');
  });

  it('has nothing to say about the examples', () => {
    const dir = new URL('../examples/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const doc = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as { scenes: unknown[] };
      expect(lintClip(compile(...doc.scenes)), file).toEqual([]);
    }
  });
});
