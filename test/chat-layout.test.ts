import { describe, expect, it } from 'vitest';
import { parseClip } from '../src/scene/validate.ts';
import type { ChatSceneSpec } from '../src/scene/schema.ts';
import {
  chatDuration,
  chatStyle,
  defaultGap,
  layoutChat,
  measureBubble,
  scrollAt,
  type BubbleLayout,
} from '../src/scenes/chat/layout.ts';
import { getEasing } from '../src/timeline/easing.ts';
import { measureText } from '../src/text/measure.ts';

const W = 1080;
const H = 1920;

function chat(messages: unknown[], extra: Record<string, unknown> = {}): ChatSceneSpec {
  const clip = parseClip({ scenes: [{ type: 'chat', contact: { name: 'Sam Lee' }, messages, ...extra }] });
  return clip.scenes[0] as ChatSceneSpec;
}

const bubbles = (items: ReturnType<typeof layoutChat>['items']) => items.filter((i): i is BubbleLayout => i.kind === 'bubble');

describe('chat bubble measurement', () => {
  const st = chatStyle(W);

  it('sizes a one-line bubble to its text plus padding', () => {
    const b = measureBubble('hey', st);
    expect(b.lines).toEqual(['hey']);
    expect(b.height).toBe(Math.ceil(st.lineHeight + st.padY * 2));
    // Very short messages get a minimum width so they stay pill-shaped.
    expect(b.width).toBeGreaterThanOrEqual(b.height);
  });

  it('wraps long text inside the max bubble width and grows in height per line', () => {
    const text = 'this is a much longer message that definitely needs to wrap onto more than one line of the bubble';
    const b = measureBubble(text, st);
    expect(b.lines.length).toBeGreaterThan(1);
    expect(b.width).toBeLessThanOrEqual(Math.ceil(st.maxBubbleWidth));
    expect(b.height).toBe(Math.ceil(b.lines.length * st.lineHeight + st.padY * 2));
    for (const line of b.lines) expect(measureText(line, st.fontSize, 400)).toBeLessThanOrEqual(st.maxBubbleWidth - st.padX * 2);
  });

  it('scales every metric with frame width', () => {
    const half = chatStyle(540);
    expect(half.fontSize).toBeCloseTo(st.fontSize / 2);
    expect(half.maxBubbleWidth).toBeCloseTo(st.maxBubbleWidth / 2);
  });
});

describe('layoutChat', () => {
  it('aligns "me" right and "them" left', () => {
    const layout = layoutChat(chat([{ from: 'them', text: 'hi' }, { from: 'me', text: 'hello' }]), W, H);
    const [them, me] = bubbles(layout.items);
    const st = layout.style;
    expect(them?.x).toBe(st.sideMargin);
    expect((me?.x ?? 0) + (me?.width ?? 0)).toBeCloseTo(W - st.sideMargin);
  });

  it('stacks items vertically with group-aware gaps', () => {
    const layout = layoutChat(
      chat([
        { from: 'them', text: 'one' },
        { from: 'them', text: 'two' },
        { from: 'me', text: 'three' },
      ]),
      W,
      H,
    );
    const [a, b, c] = bubbles(layout.items) as [BubbleLayout, BubbleLayout, BubbleLayout];
    const st = layout.style;
    expect(b.y).toBeCloseTo(a.y + a.height + st.bubbleGap);
    expect(c.y).toBeCloseTo(b.y + b.height + st.groupGap);
    // Only the last bubble of a sender group keeps its tail once the next lands.
    expect(a.tailUntil).toBe(b.appearAt);
    expect(b.tailUntil).toBe(Infinity);
  });

  it('schedules typing before "them" messages and auto-sizes the scene', () => {
    const spec = chat([
      { from: 'them', text: 'are you up?', typing: 1 },
      { from: 'me', text: 'yes', delay: 0.5, typing: 0 },
    ]);
    const layout = layoutChat(spec, W, H);
    const [first, second] = bubbles(layout.items) as [BubbleLayout, BubbleLayout];
    expect(layout.typing[0]).toMatchObject({ from: 'them', start: spec.startDelay, end: spec.startDelay + 1 });
    expect(first.appearAt).toBeCloseTo(spec.startDelay + 1);
    expect(second.appearAt).toBeCloseTo(first.appearAt + 0.5);
    expect(layout.typing).toHaveLength(1);
    expect(chatDuration(spec, layout)).toBeCloseTo(second.appearAt + layout.style.popDuration + spec.hold);
  });

  it('uses reading-time based default gaps', () => {
    expect(defaultGap(undefined)).toBe(0);
    expect(defaultGap('ok')).toBeGreaterThanOrEqual(0.35);
    expect(defaultGap('x'.repeat(500))).toBe(1.2);
    expect(defaultGap('x'.repeat(50))).toBeGreaterThan(defaultGap('x'.repeat(5)));
  });

  it('honors an explicit scene duration', () => {
    const spec = chat([{ from: 'them', text: 'hi' }], { duration: 9 });
    expect(chatDuration(spec, layoutChat(spec, W, H))).toBe(9);
  });

  it('scrolls once content overflows the viewport, and only forward', () => {
    const messages = Array.from({ length: 24 }, (_, i) => ({ from: i % 2 ? 'me' : 'them', text: `message number ${i}`, typing: 0 }));
    const layout = layoutChat(chat(messages), W, H);
    const last = layout.items[layout.items.length - 1] as BubbleLayout;
    expect(last.y + last.height).toBeGreaterThan(layout.viewportHeight);

    const offsets = layout.scroll.map((e) => e.offset);
    expect(offsets[0]).toBe(0);
    for (let i = 1; i < offsets.length; i++) expect(offsets[i]).toBeGreaterThan(offsets[i - 1] as number);
    // Final scroll puts the last bubble's bottom exactly at the viewport bottom.
    expect(offsets[offsets.length - 1]).toBeCloseTo(last.y + last.height - layout.viewportHeight);
  });

  it('interpolates scroll smoothly and continuously between events', () => {
    const ease = getEasing('linear');
    const events = [
      { time: 0, offset: 0 },
      { time: 1, offset: 100 },
      { time: 1.2, offset: 300 },
    ];
    expect(scrollAt(events, 0.5, ease, 0.4)).toBe(0);
    expect(scrollAt(events, 1.1, ease, 0.4)).toBeCloseTo(25);
    // Second event retargets mid-animation from wherever the first had reached (50).
    expect(scrollAt(events, 1.2, ease, 0.4)).toBeCloseTo(50);
    expect(scrollAt(events, 1.4, ease, 0.4)).toBeCloseTo(175);
    expect(scrollAt(events, 5, ease, 0.4)).toBe(300);
  });

  it('places timestamps in the flow', () => {
    const layout = layoutChat(chat([{ timestamp: 'Today 8:00 PM' }, { from: 'them', text: 'hi' }]), W, H);
    const [ts, b] = layout.items;
    expect(ts?.kind).toBe('timestamp');
    expect(b?.y).toBeCloseTo((ts?.height ?? 0) + layout.style.groupGap);
  });
});
