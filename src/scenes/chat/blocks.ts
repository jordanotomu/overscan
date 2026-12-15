import { frameGrid, MASK_FRAMES, typeStyle, type FrameGrid } from '../../design/frame.ts';
import { INK, readableOn, resolvePairing } from '../../design/palette.ts';
import { isChatMessage, type ChatSceneSpec } from '../../scene/schema.ts';
import { textPath, typePaths } from '../../svg/type.ts';
import { attrs, esc } from '../../svg/util.ts';
import { faceMetrics } from '../../text/shape.ts';
import { setType, type TypeBlock } from '../../text/type.ts';
import { getEasing } from '../../timeline/easing.ts';
import type { SceneRenderer } from '../types.ts';
import { scrollAt, type ScrollEvent } from './scroll.ts';

export interface SpeakerBlock {
  kind: 'block';
  from: 'me' | 'them';
  /** Set when the speaker changes; a run of messages from one person shares a single name. */
  name?: string;
  text: TypeBlock;
  receipt?: string;
  /** Edges in content px, before scrolling. */
  y: number;
  height: number;
  /** Offsets from the block's top to the name's baseline, the text's top and the receipt's baseline. */
  nameAt: number;
  textAt: number;
  receiptAt: number;
  appearAt: number;
  /** When the block opens with an ellipsis, if `typing` was set. */
  typingAt?: number;
}

export interface TimeRow {
  kind: 'time';
  text: string;
  y: number;
  height: number;
  baseline: number;
  appearAt: number;
}

export interface BlocksLayout {
  skin: 'blocks';
  grid: FrameGrid;
  items: (SpeakerBlock | TimeRow)[];
  scroll: ScrollEvent[];
  labelSize: number;
  contentEnd: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Pause before a message: time to read the one before it. */
export const readingPause = (prev: string | undefined): number => (prev === undefined ? 0 : clamp(0.55 + prev.length * 0.018, 0.65, 1.8));

/**
 * Full-width speaker blocks, stacked from the top margin. Nothing is drawn to
 * show typing unless a message asks for it: the cut is the beat.
 */
export function layoutBlocks(spec: ChatSceneSpec, width: number, height: number): BlocksLayout {
  const grid = frameGrid(width, height);
  const { scale, measure } = grid;
  const room = grid.bottom - grid.top;
  const label = typeStyle('label', scale);
  const message = typeStyle('message', scale);
  const labelCap = faceMetrics(label.face).capHeight * label.size;
  const pad = 54 * scale;

  const items: BlocksLayout['items'] = [];
  const scroll: ScrollEvent[] = [{ time: 0, offset: 0 }];
  let t = spec.startDelay;
  let y = 0;
  let lastOffset = 0;
  let prevText: string | undefined;
  let prevSpeaker: string | undefined;

  for (const item of spec.messages) {
    t += item.delay ?? readingPause(prevText);

    if (!isChatMessage(item)) {
      const rowHeight = Math.round(pad * 1.6 + labelCap);
      items.push({ kind: 'time', text: item.timestamp, y, height: rowHeight, baseline: pad * 0.8 + labelCap, appearAt: t });
      y += rowHeight;
      prevText = undefined;
      prevSpeaker = undefined;
    } else {
      const speaker = item.name ?? (item.from === 'me' ? spec.me : spec.contact.name);
      const named = speaker !== prevSpeaker;
      const text = setType(item.text, message, { maxWidth: measure, fixedSize: message.size });
      const nameAt = pad + labelCap;
      // A follow-up from the same person sits close under the message before it.
      const textAt = named ? nameAt + 36 * scale : pad * 0.2;
      const receiptAt = textAt + text.height + 40 * scale + labelCap;
      // Whole pixels, or a seam of the ground shows between two blocks of one color.
      const blockHeight = Math.round((item.receipt ? receiptAt : textAt + text.height) + pad * 1.05);
      const block: SpeakerBlock = {
        kind: 'block',
        from: item.from,
        text,
        y,
        height: blockHeight,
        nameAt,
        textAt,
        receiptAt,
        appearAt: t + (item.typing ?? 0),
      };
      if (named) block.name = speaker;
      if (item.receipt) block.receipt = item.receipt;
      if (item.typing) block.typingAt = t;
      items.push(block);
      t = block.appearAt;
      y += blockHeight;
      prevText = item.text;
      prevSpeaker = speaker;
    }

    const last = items[items.length - 1] as SpeakerBlock | TimeRow;
    const offset = y - room;
    if (offset > lastOffset) {
      scroll.push({ time: last.kind === 'block' ? (last.typingAt ?? last.appearAt) : last.appearAt, offset });
      lastOffset = offset;
    }
  }
  return { skin: 'blocks', grid, items, scroll, labelSize: label.size, contentEnd: t };
}

export interface BlockColors {
  ground: string;
  groundText: string;
  me: { field: string; color: string };
  them: { field: string; color: string };
}

/** You speak in the scene's pairing; the other side gets the same two colors swapped. */
export function blockColors(spec: ChatSceneSpec): BlockColors {
  const own = resolvePairing(spec);
  const c = spec.colors ?? {};
  const side = (field: string | undefined, text: string | undefined, base: { field: string; color: string }) => ({
    field: field ?? base.field,
    color: text ?? (field ? readableOn(field) : base.color),
  });
  const me = side(c.outgoing, c.outgoingText, own);
  const them = side(c.incoming, c.incomingText, { field: own.color, color: own.field });
  const ground = c.background ?? INK;
  return { ground, groundText: c.meta ?? readableOn(ground), me, them };
}

export const renderBlocks: SceneRenderer<ChatSceneSpec, BlocksLayout> = (ctx) => {
  const { spec, layout, width, height, local, fps } = ctx;
  const { grid, labelSize } = layout;
  const colors = blockColors(spec);
  const scroll = scrollAt(layout.scroll, local, getEasing(spec.easing), MASK_FRAMES / 30);
  const origin = Math.round(grid.top - scroll);
  const now = Math.round(local * fps);
  const reached = (seconds: number) => now >= Math.round(seconds * fps);

  let over = '';
  for (const item of layout.items) {
    const opens = item.kind === 'block' ? (item.typingAt ?? item.appearAt) : item.appearAt;
    if (!reached(opens)) break; // items are in time order
    const top = origin + item.y;
    if (top + item.height < 0 || top > height) continue;
    if (item.kind === 'time') {
      over += textPath(item.text, { x: grid.left, y: top + item.baseline, size: labelSize, face: 'label', fill: colors.groundText });
      continue;
    }
    const { field, color } = colors[item.from];
    over += `<rect${attrs({ y: top, width, height: item.height, fill: field })}/>`;
    if (item.name) over += textPath(item.name, { x: grid.left, y: top + item.nameAt, size: labelSize, face: 'label', fill: color, opacity: 0.8 });
    if (!reached(item.appearAt)) {
      const { size, face } = item.text;
      over += textPath('…', { x: grid.left, y: top + item.textAt + (item.text.lines[0]?.baseline ?? 0), size, face, fill: color });
      continue;
    }
    over += typePaths(item.text, grid.left, top + item.textAt, color);
    if (item.receipt) {
      over += textPath(item.receipt, { x: grid.left, y: top + item.receiptAt, size: labelSize, face: 'label', fill: color, opacity: 0.8 });
    }
  }
  return { under: `<rect width="${width}" height="${height}" fill="${esc(colors.ground)}"/>`, over };
};
