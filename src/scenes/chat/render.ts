import type { ChatSceneSpec } from '../../scene/schema.ts';
import { attrs, esc, group, n, scaleAround } from '../../svg/util.ts';
import { baselineOffset, graphemes, measureText } from '../../text/measure.ts';
import { FONT_FAMILY, type FontWeight } from '../../text/fonts.ts';
import { clamp01, getEasing } from '../../timeline/easing.ts';
import type { SceneContext } from '../types.ts';
import { scrollAt, type BubbleLayout, type ChatLayout, type ChatStyle } from './layout.ts';

export interface ChatPalette {
  background: string;
  header: string;
  headerText: string;
  outgoing: string;
  outgoingText: string;
  incoming: string;
  incomingText: string;
  meta: string;
  divider: string;
  composer: string;
}

const THEMES: Record<'light' | 'dark', ChatPalette> = {
  light: {
    background: '#ffffff',
    header: '#f7f7f9',
    headerText: '#111114',
    outgoing: '#3b82f6',
    outgoingText: '#ffffff',
    incoming: '#ececf1',
    incomingText: '#111114',
    meta: '#8a8a94',
    divider: '#dedee4',
    composer: '#f2f2f5',
  },
  dark: {
    background: '#0b0b0f',
    header: '#16161c',
    headerText: '#f4f4f6',
    outgoing: '#3b82f6',
    outgoingText: '#ffffff',
    incoming: '#25252d',
    incomingText: '#f4f4f6',
    meta: '#8b8b96',
    divider: '#2a2a33',
    composer: '#1c1c23',
  },
};

const AVATAR_COLORS = ['#f97316', '#8b5cf6', '#10b981', '#ec4899', '#0ea5e9', '#eab308', '#ef4444'];

export function chatPalette(spec: ChatSceneSpec): ChatPalette {
  const palette = { ...THEMES[spec.theme] };
  for (const [key, value] of Object.entries(spec.colors ?? {}) as [keyof ChatPalette, string | undefined][]) {
    if (value) palette[key] = value;
  }
  return palette;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length] ?? '#8b5cf6';
}

const text = (x: number, y: number, size: number, weight: FontWeight, fill: string, body: string, anchor?: 'middle' | 'end') =>
  `<text${attrs({ x, y, 'font-family': FONT_FAMILY, 'font-size': size, 'font-weight': weight, fill, 'text-anchor': anchor })}>${esc(body)}</text>`;

function renderHeader(spec: ChatSceneSpec, st: ChatStyle, pal: ChatPalette, W: number): string {
  const s = st.scale;
  const h = st.headerHeight;
  const cy = h - 95 * s;
  const r = 50 * s;
  const ax = 150 * s;
  const chevron = `<path d="M${n(70 * s)} ${n(cy - 26 * s)} L${n(46 * s)} ${n(cy)} L${n(70 * s)} ${n(cy + 26 * s)}" fill="none" stroke="${pal.outgoing}" stroke-width="${n(7 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const avatar =
    `<circle cx="${n(ax)}" cy="${n(cy)}" r="${n(r)}" fill="${esc(spec.contact.avatarColor ?? avatarColor(spec.contact.name))}"/>` +
    text(ax, cy + baselineOffset(38 * s, 0, 700), 38 * s, 700, '#ffffff', spec.contact.initials ?? initialsOf(spec.contact.name), 'middle');
  const nameX = ax + r + 26 * s;
  const name = spec.contact.status
    ? text(nameX, cy - 6 * s, 44 * s, 600, pal.headerText, spec.contact.name) + text(nameX, cy + 40 * s, 30 * s, 400, pal.meta, spec.contact.status)
    : text(nameX, cy + 15 * s, 46 * s, 600, pal.headerText, spec.contact.name);
  return (
    `<rect width="${W}" height="${n(h)}" fill="${pal.header}"/>` +
    `<rect y="${n(h - 2 * s)}" width="${W}" height="${n(2 * s)}" fill="${pal.divider}"/>` +
    chevron +
    avatar +
    name
  );
}

/** Text tail that fits in `width` px, prefixed with an ellipsis when cut. */
function fitTail(body: string, width: number, size: number): string {
  if (measureText(body, size, 400) <= width) return body;
  const chars = graphemes(body);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (measureText('…' + chars.slice(mid).join(''), size, 400) <= width) hi = mid;
    else lo = mid + 1;
  }
  return '…' + chars.slice(lo).join('');
}

function renderComposer(layout: ChatLayout, local: number, pal: ChatPalette, W: number, H: number): string {
  const st = layout.style;
  const s = st.scale;
  const top = H - st.composerHeight;
  const pillH = 96 * s;
  const pillY = top + (st.composerHeight - pillH) / 2 - 10 * s;
  const sendR = 44 * s;
  const pillX = st.sideMargin;
  const pillW = W - st.sideMargin * 2 - sendR * 2 - 20 * s;
  const typing = layout.typing.find((tp) => tp.from === 'me' && local >= tp.start && local < tp.end);
  let typed = '';
  if (typing) {
    const chars = graphemes(typing.text);
    const k = Math.floor(chars.length * clamp01((local - typing.start) / (typing.end - typing.start)));
    typed = chars.slice(0, Math.max(1, k)).join('');
  }
  const fontSize = 38 * s;
  const tx = pillX + 34 * s;
  const ty = pillY + baselineOffset(fontSize, pillH);
  const inner = pillW - 68 * s;
  let content: string;
  if (typed) {
    const shown = fitTail(typed, inner - 10 * s, fontSize);
    const caretX = tx + measureText(shown, fontSize, 400) + 4 * s;
    const caretOn = Math.floor(local * 2.5) % 2 === 0;
    content =
      text(tx, ty, fontSize, 400, pal.headerText, shown) +
      (caretOn ? `<rect${attrs({ x: caretX, y: pillY + 24 * s, width: 4 * s, height: pillH - 48 * s, rx: 2 * s, fill: pal.outgoing })}/>` : '');
  } else {
    content = text(tx, ty, fontSize, 400, pal.meta, 'Message');
  }
  const sendX = W - st.sideMargin - sendR;
  const sendY = pillY + pillH / 2;
  const arrow = `<path d="M${n(sendX)} ${n(sendY + 18 * s)} L${n(sendX)} ${n(sendY - 18 * s)} M${n(sendX - 15 * s)} ${n(sendY - 4 * s)} L${n(sendX)} ${n(sendY - 19 * s)} L${n(sendX + 15 * s)} ${n(sendY - 4 * s)}" fill="none" stroke="#ffffff" stroke-width="${n(6 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return (
    `<rect${attrs({ y: top, width: W, height: st.composerHeight, fill: pal.background })}/>` +
    `<rect${attrs({ y: top, width: W, height: 2 * s, fill: pal.divider })}/>` +
    `<rect${attrs({ x: pillX, y: pillY, width: pillW, height: pillH, rx: pillH / 2, fill: pal.composer })}/>` +
    content +
    `<circle${attrs({ cx: sendX, cy: sendY, r: sendR, fill: typed ? pal.outgoing : pal.divider })}/>` +
    arrow
  );
}

function tailPath(b: BubbleLayout, top: number, s: number): string {
  const bottom = top + b.height;
  if (b.from === 'me') {
    const r = b.x + b.width;
    return `M${n(r - 22 * s)} ${n(bottom - 40 * s)} Q${n(r - 4 * s)} ${n(bottom - 6 * s)} ${n(r + 14 * s)} ${n(bottom)} Q${n(r - 18 * s)} ${n(bottom + 2 * s)} ${n(r - 42 * s)} ${n(bottom - 10 * s)} Z`;
  }
  const l = b.x;
  return `M${n(l + 22 * s)} ${n(bottom - 40 * s)} Q${n(l + 4 * s)} ${n(bottom - 6 * s)} ${n(l - 14 * s)} ${n(bottom)} Q${n(l + 18 * s)} ${n(bottom + 2 * s)} ${n(l + 42 * s)} ${n(bottom - 10 * s)} Z`;
}

function renderBubble(b: BubbleLayout, top: number, local: number, st: ChatStyle, pal: ChatPalette, ease: (t: number) => number): string {
  const s = st.scale;
  const p = ease((local - b.appearAt) / st.popDuration);
  const fill = b.from === 'me' ? pal.outgoing : pal.incoming;
  const color = b.from === 'me' ? pal.outgoingText : pal.incomingText;
  const rx = Math.min(st.radius, b.height / 2);
  let out = '';
  if (local < b.tailUntil) out += `<path d="${tailPath(b, top, s)}" fill="${fill}"/>`;
  out += `<rect${attrs({ x: b.x, y: top, width: b.width, height: b.height, rx, fill })}/>`;
  const base = baselineOffset(st.fontSize, st.lineHeight);
  b.lines.forEach((line, i) => {
    out += text(b.x + st.padX, top + st.padY + i * st.lineHeight + base, st.fontSize, 400, color, line);
  });
  if (b.receipt) {
    const ry = top + b.height + st.receiptHeight * 0.75;
    out += b.from === 'me'
      ? text(b.x + b.width - 6 * s, ry, st.receiptSize, 600, pal.meta, b.receipt, 'end')
      : text(b.x + 6 * s, ry, st.receiptSize, 600, pal.meta, b.receipt);
  }
  const anchorX = b.from === 'me' ? b.x + b.width : b.x;
  return group(out, { opacity: clamp01(p * 1.6), transform: scaleAround(0.82 + 0.18 * p, anchorX, top + b.height) });
}

function renderTypingIndicator(y: number, local: number, start: number, st: ChatStyle, pal: ChatPalette): string {
  const s = st.scale;
  const h = st.lineHeight + st.padY * 2;
  const x = st.sideMargin;
  const fade = clamp01((local - start) / 0.15);
  let dots = '';
  for (let i = 0; i < 3; i++) {
    const phase = local * 1.6 - i * 0.18;
    const lift = Math.max(0, Math.sin(phase * Math.PI * 2)) * 9 * s;
    const alpha = 0.45 + 0.55 * Math.max(0, Math.sin(phase * Math.PI * 2));
    dots += `<circle${attrs({ cx: x + 45 * s + i * 30 * s, cy: y + h / 2 - lift, r: 10 * s, fill: pal.meta, opacity: alpha })}/>`;
  }
  return group(`<rect${attrs({ x, y, width: st.typingWidth, height: h, rx: h / 2, fill: pal.incoming })}/>${dots}`, {
    opacity: fade,
    transform: scaleAround(0.8 + 0.2 * fade, x, y + h),
  });
}

export function renderChat(ctx: SceneContext): string {
  const { scene, local, clip, defs, id } = ctx;
  const spec = scene.spec as ChatSceneSpec;
  const layout = scene.chat;
  if (!layout) throw new Error('chat scene was not compiled');
  const { width: W, height: H } = clip;
  const st = layout.style;
  const pal = chatPalette(spec);
  const ease = getEasing(spec.easing);

  const scroll = scrollAt(layout.scroll, local, ease, st.scrollDuration);
  const originY = st.headerHeight + st.contentPadTop - scroll;
  const viewTop = st.headerHeight;
  const viewBottom = H - st.composerHeight;

  let body = '';
  for (const item of layout.items) {
    if (local < item.appearAt) break; // items are in time order
    const top = originY + item.y;
    const extra = item.kind === 'bubble' && item.receipt ? st.receiptHeight : 0;
    if (top + item.height + extra < viewTop || top > viewBottom) continue; // culled
    if (item.kind === 'timestamp') {
      const p = clamp01((local - item.appearAt) / 0.3);
      body += group(text(W / 2, top + item.height * 0.62, st.timestampSize, 600, pal.meta, item.text, 'middle'), { opacity: p });
    } else {
      body += renderBubble(item, top, local, st, pal, ease);
    }
  }
  for (const tp of layout.typing) {
    if (tp.from === 'them' && local >= tp.start && local < tp.end) {
      body += renderTypingIndicator(originY + tp.y, local, tp.start, st, pal);
    }
  }

  const clipId = `${id}msgs`;
  defs.push(`<clipPath id="${clipId}"><rect${attrs({ y: viewTop, width: W, height: viewBottom - viewTop })}/></clipPath>`);
  return (
    `<rect width="${W}" height="${H}" fill="${pal.background}"/>` +
    group(body, { clip: clipId }) +
    renderHeader(spec, st, pal, W) +
    renderComposer(layout, local, pal, W, H)
  );
}
