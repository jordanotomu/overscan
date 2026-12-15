import type { Face } from './fonts.ts';
import { advance, dropMissing, faceMetrics, graphemes, type ShapeOptions } from './shape.ts';

export { graphemes } from './shape.ts';

/**
 * Advance width of `text` in px, from the same glyph runs that are drawn.
 * Layout and rasterization therefore agree on line breaks.
 */
export function measureText(text: string, size: number, face: Face, opts: ShapeOptions = {}): number {
  return advance(text, size, face, opts);
}

/** Ascent and descent in px for a font size (both positive). */
export function fontMetrics(size: number, face: Face = 400): { ascent: number; descent: number } {
  const m = faceMetrics(face);
  return { ascent: m.ascent * size, descent: m.descent * size };
}

/**
 * Baseline offset that vertically centers a line's glyph box inside a line
 * box of `lineHeight` px, measured from the top of the line box.
 */
export function baselineOffset(size: number, lineHeight: number, face: Face = 400): number {
  const { ascent, descent } = fontMetrics(size, face);
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

/** Split a single word that is wider than maxWidth into character runs. */
function breakWord(word: string, maxWidth: number, size: number, face: Face, opts: ShapeOptions): string[] {
  const parts: string[] = [];
  let current = '';
  for (const ch of graphemes(word)) {
    const next = current + ch;
    if (current && measureText(next, size, face, opts) > maxWidth) {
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
export function wrapText(text: string, maxWidth: number, size: number, face: Face, opts: ShapeOptions = {}): string[] {
  const lines: string[] = [];
  for (const paragraph of dropMissing(text, face).split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, size, face, opts) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (measureText(word, size, face, opts) <= maxWidth) {
        line = word;
      } else {
        const pieces = breakWord(word, maxWidth, size, face, opts);
        line = pieces.pop() ?? '';
        lines.push(...pieces);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Widest line in px. */
export function maxLineWidth(lines: readonly string[], size: number, face: Face, opts: ShapeOptions = {}): number {
  let w = 0;
  for (const line of lines) w = Math.max(w, measureText(line, size, face, opts));
  return w;
}
