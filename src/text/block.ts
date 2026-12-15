import type { FontWeight } from './fonts.ts';
import { baselineOffset, measureText, wrapText } from './measure.ts';
import { dropMissing } from './shape.ts';

export interface WordBox {
  text: string;
  /** Left edge relative to the block. */
  x: number;
  /** Baseline relative to the block top. */
  baseline: number;
  line: number;
  highlight: boolean;
}

export interface TextBlock {
  size: number;
  weight: FontWeight;
  lineHeight: number;
  lines: string[];
  words: WordBox[];
  /** Width of the widest line. */
  width: number;
  height: number;
}

export interface TextBlockOptions {
  maxWidth: number;
  weight: FontWeight;
  /** Fixed size in px. When omitted, the largest size in [minSize, maxSize] that fits maxHeight is used. */
  size?: number | undefined;
  minSize?: number;
  maxSize?: number;
  maxHeight?: number;
  maxLines?: number;
  lineHeight?: number;
  align?: 'left' | 'center';
  highlight?: readonly string[];
}

export const normalizeWord = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

function layoutAt(text: string, size: number, opts: TextBlockOptions): TextBlock {
  const lineHeight = size * (opts.lineHeight ?? 1.12);
  const lines = wrapText(text, opts.maxWidth, size, opts.weight);
  const highlight = new Set((opts.highlight ?? []).map(normalizeWord));
  const space = measureText(' ', size, opts.weight);
  const base = baselineOffset(size, lineHeight, opts.weight);
  const words: WordBox[] = [];
  let width = 0;
  lines.forEach((line, i) => {
    const lineWidth = measureText(line, size, opts.weight);
    width = Math.max(width, lineWidth);
    let x = opts.align === 'left' ? 0 : (opts.maxWidth - lineWidth) / 2;
    for (const word of line.split(' ').filter(Boolean)) {
      words.push({
        text: word,
        x,
        baseline: i * lineHeight + base,
        line: i,
        highlight: highlight.has(normalizeWord(word)),
      });
      x += measureText(word, size, opts.weight) + space;
    }
  });
  return { size, weight: opts.weight, lineHeight, lines, words, width, height: lines.length * lineHeight };
}

/**
 * Wrap and position text word by word. With no fixed size, steps the font
 * size down until the block fits maxHeight and maxLines.
 */
export function layoutTextBlock(source: string, opts: TextBlockOptions): TextBlock {
  const text = dropMissing(source, opts.weight);
  if (opts.size !== undefined) return layoutAt(text, opts.size, opts);
  const max = opts.maxSize ?? 140;
  const min = opts.minSize ?? 32;
  let block = layoutAt(text, max, opts);
  for (let size = max; size >= min; size -= 4) {
    block = layoutAt(text, size, opts);
    const fitsHeight = opts.maxHeight === undefined || block.height <= opts.maxHeight;
    const fitsLines = opts.maxLines === undefined || block.lines.length <= opts.maxLines;
    if (fitsHeight && fitsLines && !brokeAWord(text, block.lines)) return block;
  }
  return block;
}

/** True if wrapping had to split a word across lines. */
function brokeAWord(text: string, lines: readonly string[]): boolean {
  const words = new Set(text.split(/\s+/).filter(Boolean));
  return lines.some((line) => line.split(' ').some((w) => w && !words.has(w)));
}
