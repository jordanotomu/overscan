import { isChatMessage, type ChatSceneSpec } from '../../scene/schema.ts';
import { maxLineWidth, wrapText } from '../../text/measure.ts';
import type { ScrollEvent } from './scroll.ts';

export { scrollAt, type ScrollEvent } from './scroll.ts';

/** Weight of the text face used in bubbles. */
export const BUBBLE_FACE = 400;

/** Pixel metrics for the phone skin. Everything scales with frame width. */
export interface ChatStyle {
  scale: number;
  fontSize: number;
  lineHeight: number;
  padX: number;
  padY: number;
  maxBubbleWidth: number;
  sideMargin: number;
  /** Vertical gap between consecutive bubbles from the same sender. */
  bubbleGap: number;
  /** Vertical gap when the sender changes or around timestamps. */
  groupGap: number;
  timestampSize: number;
  timestampHeight: number;
  receiptSize: number;
  receiptHeight: number;
  headerHeight: number;
  composerHeight: number;
  contentPadTop: number;
  typingWidth: number;
  /** Seconds kept after the last bubble lands, and the scroll easing window. */
  popDuration: number;
  scrollDuration: number;
}

export function chatStyle(width: number): ChatStyle {
  const s = width / 1080;
  const fontSize = 68 * s;
  const lineHeight = 76 * s;
  const padY = 22 * s;
  return {
    scale: s,
    fontSize,
    lineHeight,
    padX: 32 * s,
    padY,
    maxBubbleWidth: width * 0.72,
    sideMargin: 54 * s,
    bubbleGap: 10 * s,
    groupGap: 30 * s,
    timestampSize: 36 * s,
    timestampHeight: 70 * s,
    receiptSize: 34 * s,
    receiptHeight: 48 * s,
    headerHeight: 250 * s,
    composerHeight: 170 * s,
    contentPadTop: 48 * s,
    typingWidth: 150 * s,
    popDuration: 0.1,
    scrollDuration: 0.2,
  };
}

export interface BubbleLayout {
  kind: 'bubble';
  from: 'me' | 'them';
  text: string;
  lines: string[];
  /** Left edge in frame px. */
  x: number;
  /** Top edge in content px (before scrolling). */
  y: number;
  width: number;
  height: number;
  appearAt: number;
  /** Time the next bubble in the same sender group lands (tail moves to it). */
  tailUntil: number;
  receipt?: string;
}

export interface TimestampLayout {
  kind: 'timestamp';
  text: string;
  y: number;
  height: number;
  appearAt: number;
}

export interface TypingLayout {
  from: 'me' | 'them';
  text: string;
  start: number;
  end: number;
  /** Content y of the indicator (same slot the bubble will occupy). */
  y: number;
}

export interface ChatLayout {
  style: ChatStyle;
  items: (BubbleLayout | TimestampLayout)[];
  typing: TypingLayout[];
  scroll: ScrollEvent[];
  /** Visible height of the message area in px. */
  viewportHeight: number;
  /** Time (s) the last item finishes animating in. */
  contentEnd: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Default pause before an item, based on how long the previous text takes to read. */
export function defaultGap(prevText: string | undefined): number {
  if (prevText === undefined) return 0;
  return clamp(0.3 + prevText.length * 0.012, 0.35, 1.2);
}

/** Default typing time for a message of a given length. */
export function defaultTyping(from: 'me' | 'them', text: string): number {
  return from === 'them'
    ? clamp(0.6 + text.length * 0.02, 0.8, 2.0)
    : clamp(0.3 + text.length * 0.035, 0.5, 1.8);
}

/** Wrap a message and compute its bubble box (without position). */
export function measureBubble(text: string, style: ChatStyle): { lines: string[]; width: number; height: number } {
  const inner = style.maxBubbleWidth - style.padX * 2;
  const lines = wrapText(text, inner, style.fontSize, BUBBLE_FACE);
  const width = Math.ceil(maxLineWidth(lines, style.fontSize, BUBBLE_FACE) + style.padX * 2);
  const height = Math.ceil(lines.length * style.lineHeight + style.padY * 2);
  return { lines, width: Math.max(width, Math.ceil(style.lineHeight + style.padY * 2)), height };
}

/**
 * Lay out a chat scene for the phone skin: schedule every item in time, place it in content
 * space, and derive the scroll events that keep the newest item in view.
 * Pure function of (scene, frame width, frame height).
 */
export function layoutChat(scene: ChatSceneSpec, width: number, height: number): ChatLayout {
  const style = chatStyle(width);
  const viewportHeight = height - style.headerHeight - style.composerHeight - style.contentPadTop;
  const items: (BubbleLayout | TimestampLayout)[] = [];
  const typing: TypingLayout[] = [];
  const scroll: ScrollEvent[] = [{ time: 0, offset: 0 }];

  let t = scene.startDelay;
  let y = 0;
  let prevText: string | undefined;
  let prev: BubbleLayout | TimestampLayout | undefined;
  let lastScroll = 0;

  const pushScroll = (time: number, bottom: number) => {
    const offset = Math.max(0, bottom - viewportHeight);
    if (offset > lastScroll) {
      scroll.push({ time, offset });
      lastScroll = offset;
    }
  };

  for (const item of scene.messages) {
    t += item.delay ?? defaultGap(prevText);

    if (!isChatMessage(item)) {
      if (prev) y += style.groupGap;
      const ts: TimestampLayout = { kind: 'timestamp', text: item.timestamp, y, height: style.timestampHeight, appearAt: t };
      items.push(ts);
      y += ts.height;
      pushScroll(t, y);
      prev = ts;
      prevText = undefined;
      continue;
    }

    const sameGroup = prev?.kind === 'bubble' && prev.from === item.from;
    if (prev) y += sameGroup ? style.bubbleGap : style.groupGap;

    const { lines, width: bw, height: bh } = measureBubble(item.text, style);
    const typingTime = item.typing ?? defaultTyping(item.from, item.text);
    if (typingTime > 0) {
      typing.push({ from: item.from, text: item.text, start: t, end: t + typingTime, y });
      // The "them" indicator occupies the bubble slot, so scroll it into view.
      if (item.from === 'them') pushScroll(t, y + style.lineHeight + style.padY * 2);
      t += typingTime;
    }

    const x = item.from === 'me' ? width - style.sideMargin - bw : style.sideMargin;
    const bubble: BubbleLayout = {
      kind: 'bubble',
      from: item.from,
      text: item.text,
      lines,
      x,
      y,
      width: bw,
      height: bh,
      appearAt: t,
      tailUntil: Number.POSITIVE_INFINITY,
      ...(item.receipt !== undefined && { receipt: item.receipt }),
    };
    if (sameGroup && prev?.kind === 'bubble') prev.tailUntil = t;
    items.push(bubble);
    y += bh + (item.receipt ? style.receiptHeight : 0);
    pushScroll(t, y);
    prev = bubble;
    prevText = item.text;
  }

  return { style, items, typing, scroll, viewportHeight, contentEnd: t + style.popDuration };
}

/** Resolve a chat scene's duration ("auto" = last item + pop + hold). */
export function chatDuration(scene: ChatSceneSpec, layout: { contentEnd: number }): number {
  return scene.duration === 'auto' ? layout.contentEnd + scene.hold : scene.duration;
}
