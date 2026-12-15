import { INK, readableOn, resolvePairing, WHITE } from '../../design/palette.ts';
import type { ChatSceneSpec } from '../../scene/schema.ts';
import { textPath } from '../../svg/type.ts';
import { attrs, esc, group } from '../../svg/util.ts';
import { baselineOffset, graphemes, measureText } from '../../text/measure.ts';
import type { Face } from '../../text/fonts.ts';
import { clamp01, getEasing } from '../../timeline/easing.ts';
import type { SceneRenderer } from '../types.ts';
import { BUBBLE_FACE, type BubbleLayout, type ChatLayout, type ChatStyle } from './layout.ts';
import { scrollAt } from './scroll.ts';

export interface PhoneLayout extends ChatLayout {
  skin: 'phone';
}

export interface PhonePalette {
  background: string;
  header: string;
  headerText: string;
  outgoing: string;
  outgoingText: string;
  incoming: string;
  incomingText: string;
  meta: string;
  divider: string;
}

const THEMES = {
  light: { background: WHITE, header: WHITE, headerText: INK, meta: '#5C5C58', divider: INK },
  dark: { background: INK, header: INK, headerText: WHITE, meta: '#A8A8A4', divider: WHITE },
} as const;

export function phonePalette(spec: ChatSceneSpec): PhonePalette {
  const { field, color } = resolvePairing(spec);
  const c = spec.colors ?? {};
  const theme = THEMES[spec.theme];
  return {
    background: c.background ?? theme.background,
    header: c.header ?? theme.header,
    headerText: c.headerText ?? theme.headerText,
    outgoing: c.outgoing ?? field,
    outgoingText: c.outgoingText ?? (c.outgoing ? readableOn(c.outgoing) : color),
    incoming: c.incoming ?? color,
    incomingText: c.incomingText ?? (c.incoming ? readableOn(c.incoming) : field),
    meta: c.meta ?? theme.meta,
    divider: theme.divider,
  };
}

const text = (x: number, y: number, size: number, face: Face, fill: string, body: string, align?: 'middle' | 'end') =>
  textPath(body, { x, y, size, face, fill, align });

const box = (x: number, y: number, width: number, height: number, fill: string) =>
  `<rect${attrs({ x, y, width, height, fill })}/>`;

/** Name and status, flush left over a rule, with a square of initials if the scene asks for one. */
function renderHeader(spec: ChatSceneSpec, st: ChatStyle, pal: PhonePalette, W: number): string {
  const s = st.scale;
  const h = st.headerHeight;
  const { name, status, initials, avatarColor } = spec.contact;
  let x = st.sideMargin;
  let avatar = '';
  if (initials || avatarColor) {
    const size = 104 * s;
    const fill = avatarColor ?? pal.outgoing;
    const letters = initials ?? (name.trim()[0] ?? '').toUpperCase();
    const letterFill = avatarColor ? readableOn(avatarColor) : pal.outgoingText;
    avatar = box(x, h - 36 * s - size, size, size, fill) + text(x + size / 2, h - 36 * s - size / 2 + 17 * s, 50 * s, 'display', letterFill, letters, 'middle');
    x += size + 30 * s;
  }
  const label = status
    ? text(x, h - 94 * s, 60 * s, 600, pal.headerText, name) + text(x, h - 40 * s, 36 * s, 'label', pal.meta, status)
    : text(x, h - 50 * s, 64 * s, 600, pal.headerText, name);
  return box(0, 0, W, h, pal.header) + box(0, h - 4 * s, W, 4 * s, pal.divider) + avatar + label;
}

/** Text tail that fits in `width` px, prefixed with an ellipsis when cut. */
function fitTail(body: string, width: number, size: number, face: Face): string {
  if (measureText(body, size, face) <= width) return body;
  const chars = graphemes(body);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (measureText('…' + chars.slice(mid).join(''), size, face) <= width) hi = mid;
    else lo = mid + 1;
  }
  return '…' + chars.slice(lo).join('');
}

function renderComposer(layout: ChatLayout, local: number, pal: PhonePalette, W: number, H: number): string {
  const st = layout.style;
  const s = st.scale;
  const top = H - st.composerHeight;
  const typing = layout.typing.find((tp) => tp.from === 'me' && local >= tp.start && local < tp.end);
  let typed = '';
  if (typing) {
    const chars = graphemes(typing.text);
    const k = Math.floor(chars.length * clamp01((local - typing.start) / (typing.end - typing.start)));
    typed = chars.slice(0, Math.max(1, k)).join('');
  }
  const size = 52 * s;
  const x = st.sideMargin;
  const y = top + 84 * s;
  const sendWidth = measureText('Send', size, 600);
  const send = text(W - x, y, size, 600, typed ? pal.headerText : pal.meta, 'Send', 'end');
  let content = text(x, y, size, BUBBLE_FACE, pal.meta, 'Message');
  if (typed) {
    const shown = fitTail(typed, W - x * 2 - sendWidth - 60 * s, size, BUBBLE_FACE);
    const caretX = x + measureText(shown, size, BUBBLE_FACE) + 5 * s;
    content = text(x, y, size, BUBBLE_FACE, pal.headerText, shown) + box(caretX, y - 44 * s, 5 * s, 54 * s, pal.headerText);
  }
  return box(0, top, W, st.composerHeight, pal.background) + box(0, top, W, 4 * s, pal.divider) + content + send;
}

/** A square-cornered bubble. The last one in a run from the same person keeps a small corner pointing at them. */
function renderBubble(b: BubbleLayout, top: number, local: number, st: ChatStyle, pal: PhonePalette): string {
  const s = st.scale;
  const mine = b.from === 'me';
  const fill = mine ? pal.outgoing : pal.incoming;
  const color = mine ? pal.outgoingText : pal.incomingText;
  let out = box(b.x, top, b.width, b.height, fill);
  if (local < b.tailUntil) {
    const edge = mine ? b.x + b.width : b.x;
    const tip = (mine ? 22 : -22) * s;
    out += `<path${attrs({ transform: `translate(${edge} ${top + b.height})`, fill })} d="M0 ${-22 * s}L${tip} 0L0 0Z"/>`;
  }
  const base = baselineOffset(st.fontSize, st.lineHeight, BUBBLE_FACE);
  b.lines.forEach((line, i) => {
    out += text(b.x + st.padX, top + st.padY + i * st.lineHeight + base, st.fontSize, BUBBLE_FACE, color, line);
  });
  if (b.receipt) {
    const y = top + b.height + st.receiptHeight * 0.8;
    out += mine
      ? text(b.x + b.width, y, st.receiptSize, 'label', pal.meta, b.receipt, 'end')
      : text(b.x, y, st.receiptSize, 'label', pal.meta, b.receipt);
  }
  return out;
}

/** Three squares that darken in turn, six frames each at 30 fps. */
function renderTyping(y: number, local: number, start: number, st: ChatStyle, pal: PhonePalette): string {
  const s = st.scale;
  const h = st.lineHeight + st.padY * 2;
  const active = Math.floor((local - start) / 0.2) % 3;
  let out = box(st.sideMargin, y, st.typingWidth, h, pal.incoming);
  for (let i = 0; i < 3; i++) {
    const size = 16 * s;
    const x = st.sideMargin + st.typingWidth / 2 + (i - 1) * 36 * s - size / 2;
    out += `<rect${attrs({ x, y: y + h / 2 - size / 2, width: size, height: size, fill: pal.incomingText, 'fill-opacity': i === active ? 1 : 0.35 })}/>`;
  }
  return out;
}

export const renderPhone: SceneRenderer<ChatSceneSpec, PhoneLayout> = (ctx) => {
  const { spec, layout, local, defs, id, width: W, height: H } = ctx;
  const st = layout.style;
  const pal = phonePalette(spec);

  const scroll = scrollAt(layout.scroll, local, getEasing(spec.easing), st.scrollDuration);
  const originY = st.headerHeight + st.contentPadTop - scroll;
  const viewTop = st.headerHeight;
  const viewBottom = H - st.composerHeight;

  let body = '';
  for (const item of layout.items) {
    if (local < item.appearAt - 1e-9) break; // items are in time order
    const top = originY + item.y;
    const extra = item.kind === 'bubble' && item.receipt ? st.receiptHeight : 0;
    if (top + item.height + extra < viewTop || top > viewBottom) continue; // culled
    body +=
      item.kind === 'timestamp'
        ? text(st.sideMargin, top + item.height * 0.62, st.timestampSize, 'label', pal.meta, item.text)
        : renderBubble(item, top, local, st, pal);
  }
  for (const tp of layout.typing) {
    if (tp.from === 'them' && local >= tp.start && local < tp.end) body += renderTyping(originY + tp.y, local, tp.start, st, pal);
  }

  const clipId = `${id}msgs`;
  defs.push(`<clipPath id="${clipId}"><rect${attrs({ y: viewTop, width: W, height: viewBottom - viewTop })}/></clipPath>`);
  return {
    under: `<rect width="${W}" height="${H}" fill="${esc(pal.background)}"/>`,
    over: group(body, { clip: clipId }) + renderHeader(spec, st, pal, W) + renderComposer(layout, local, pal, W, H),
  };
};
