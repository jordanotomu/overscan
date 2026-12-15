/** Small helpers for building deterministic SVG strings. */

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/**
 * Format a number with at most 2 decimals. Keeps SVG output compact and
 * stable across platforms, which matters because frames are cached by hash.
 */
export function n(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

export function attrs(map: Record<string, string | number | undefined | false>): string {
  let out = '';
  for (const [k, v] of Object.entries(map)) {
    if (v === undefined || v === false) continue;
    out += ` ${k}="${typeof v === 'number' ? n(v) : esc(v)}"`;
  }
  return out;
}

/** Wrap content in a group, omitting no-op transforms and opacity. */
export function group(content: string, opts: { transform?: string; opacity?: number; clip?: string } = {}): string {
  const { transform, opacity, clip } = opts;
  if (opacity !== undefined && opacity <= 0) return '';
  const a = attrs({
    transform: transform || undefined,
    opacity: opacity !== undefined && opacity < 1 ? opacity : undefined,
    'clip-path': clip ? `url(#${clip})` : undefined,
  });
  return a ? `<g${a}>${content}</g>` : content;
}

/** Transform that scales around a point. */
export function scaleAround(s: number, cx: number, cy: number): string {
  if (Math.abs(s - 1) < 1e-4) return '';
  return `translate(${n(cx)} ${n(cy)}) scale(${Math.round(s * 10000) / 10000}) translate(${n(-cx)} ${n(-cy)})`;
}

/** Linear gradient definition for an angle in degrees (0 = left to right). */
export function linearGradient(id: string, from: string, to: string, angle: number): string {
  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad) / 2;
  const dy = Math.sin(rad) / 2;
  return (
    `<linearGradient id="${id}" x1="${n(0.5 - dx)}" y1="${n(0.5 - dy)}" x2="${n(0.5 + dx)}" y2="${n(0.5 + dy)}">` +
    `<stop offset="0" stop-color="${esc(from)}"/><stop offset="1" stop-color="${esc(to)}"/></linearGradient>`
  );
}
