import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';
import { fontPath, type FontWeight } from './fonts.ts';

const fonts = new Map<FontWeight, opentype.Font>();

function font(weight: FontWeight): opentype.Font {
  let f = fonts.get(weight);
  if (!f) {
    const buf = readFileSync(fontPath(weight));
    f = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    fonts.set(weight, f);
  }
  return f;
}

const widthCache = new Map<string, number>();
const WIDTH_CACHE_MAX = 20_000;

/**
 * Advance width of `text` in px, using the same font files resvg renders with
 * (kerning applied). Layout and rasterization therefore agree on line breaks.
 */
export function measureText(text: string, size: number, weight: FontWeight): number {
  const key = `${weight}|${size}|${text}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  const w = font(weight).getAdvanceWidth(text, size, { kerning: true });
  if (widthCache.size >= WIDTH_CACHE_MAX) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

/** Ascent and descent in px for a font size (both positive). */
export function fontMetrics(size: number, weight: FontWeight = 400): { ascent: number; descent: number } {
  const f = font(weight);
  return {
    ascent: (f.ascender / f.unitsPerEm) * size,
    descent: (-f.descender / f.unitsPerEm) * size,
  };
}

/**
 * Baseline offset that vertically centers a line's glyph box inside a line
 * box of `lineHeight` px, measured from the top of the line box.
 */
export function baselineOffset(size: number, lineHeight: number, weight: FontWeight = 400): number {
  const { ascent, descent } = fontMetrics(size, weight);
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Split text into user-perceived characters (keeps emoji and combining marks intact). */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

/** Split a single word that is wider than maxWidth into character runs. */
function breakWord(word: string, maxWidth: number, size: number, weight: FontWeight): string[] {
  const parts: string[] = [];
  let current = '';
  for (const ch of graphemes(word)) {
    const next = current + ch;
    if (current && measureText(next, size, weight) > maxWidth) {
      parts.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Greedy word wrap. Respects explicit newlines, collapses runs of spaces, and
 * hard-breaks words that cannot fit on a line by themselves.
 */
export function wrapText(text: string, maxWidth: number, size: number, weight: FontWeight): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, size, weight) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measureText(word, size, weight) <= maxWidth) {
        line = word;
      } else {
        const pieces = breakWord(word, maxWidth, size, weight);
        line = pieces.pop() ?? '';
        lines.push(...pieces);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Widest line in px. */
export function maxLineWidth(lines: readonly string[], size: number, weight: FontWeight): number {
  let w = 0;
  for (const line of lines) w = Math.max(w, measureText(line, size, weight));
  return w;
}
