import type { Face } from './fonts.ts';
import { dropMissing, faceMetrics, inkLeft, inkTop } from './shape.ts';
import { measureText, wrapText } from './measure.ts';

export interface TypeStyle {
  face: Face;
  /** Largest (and preferred) size in px. */
  size: number;
  /** Smallest size the text may shrink to. */
  minSize: number;
  /** Baseline to baseline, as a multiple of size. */
  leading: number;
  /** Letter spacing in em. */
  tracking: number;
}

export interface TypeLine {
  text: string;
  /** Offset from the block's left edge that puts the first letter's ink on it. */
  x: number;
  /** Baseline, measured from the block's top. */
  baseline: number;
}

/**
 * Flush-left lines of one face. The block is measured from the top of the
 * first line's capitals to the last baseline, so anchoring it to a margin puts
 * the letters on the margin instead of an invisible line box.
 */
export interface TypeBlock {
  face: Face;
  size: number;
  tracking: number;
  lines: TypeLine[];
  width: number;
  height: number;
  /** False when even the smallest size didn't fit the space. */
  fits: boolean;
}

export interface TypeBox {
  maxWidth: number;
  maxHeight?: number;
  /** Even out line lengths instead of filling each line. Avoids a last line with one short word. */
  balance?: boolean;
  /** Exact size in px; skips fitting. */
  fixedSize?: number | undefined;
}

/** Ink higher than this (in em) is a capital with an accent; plain ascenders stop well below it. */
const ACCENTED = 0.8;

function broken(text: string, lines: readonly string[]): boolean {
  const words = new Set(text.split(/\s+/));
  return lines.some((line) => line.split(' ').some((w) => w && !words.has(w)));
}

/**
 * Break a paragraph into exactly `count` lines of similar length, by
 * minimizing the squared space left over. Only called with a count that
 * greedy wrapping has already reached, so a solution exists.
 */
function balance(words: readonly string[], count: number, maxWidth: number, width: (line: string) => number): string[] {
  const n = words.length;
  // best[k][i]: lowest cost of setting words[i..] in k lines; next[k][i]: where its second line starts.
  const best = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const next = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(n));
  (best[0] as number[])[n] = 0;
  for (let k = 1; k <= count; k++) {
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j <= n; j++) {
        const slack = maxWidth - width(words.slice(i, j).join(' '));
        if (slack < 0) break;
        const cost = slack * slack + (best[k - 1]?.[j] ?? Infinity);
        if (cost < (best[k]?.[i] ?? Infinity)) {
          (best[k] as number[])[i] = cost;
          (next[k] as number[])[i] = j;
        }
      }
    }
  }
  if (best[count]?.[0] === Infinity) return [];
  const lines: string[] = [];
  for (let k = count, i = 0; k > 0; k--) {
    const j = next[k]?.[i] ?? n;
    lines.push(words.slice(i, j).join(' '));
    i = j;
  }
  return lines;
}

/** Set text at the largest size, up to the style's, that fits the box without splitting a word. */
export function setType(source: string, style: TypeStyle, box: TypeBox): TypeBlock {
  const text = dropMissing(source, style.face);
  const { capHeight } = faceMetrics(style.face);
  const { tracking } = style;
  const at = (size: number) => {
    const lines = wrapText(text, box.maxWidth, size, style.face, { tracking });
    // Tight display leading leaves no room for accents on capitals, so open it up when there are any.
    const leading = lines.slice(1).some((line) => inkTop(line, style.face) > ACCENTED) ? Math.max(style.leading, 1.02) : style.leading;
    return { size, lines, leading, height: capHeight * size + (lines.length - 1) * leading * size };
  };
  const heightOk = (b: { height: number }) => box.maxHeight === undefined || b.height <= box.maxHeight;
  const paragraphs = text.split('\n').length;

  let chosen = at(box.fixedSize ?? style.size);
  let fits = heightOk(chosen) && !broken(text, chosen.lines);
  if (box.fixedSize === undefined) {
    const step = Math.max(1, style.size / 60);
    // A line break the author typed should stay the only break on its line, if
    // a size within 30% allows it. Past that, let lines wrap and keep the size.
    const passes = paragraphs > 1 ? [{ floor: style.size * 0.7, strict: true }, { floor: style.minSize, strict: false }] : [{ floor: style.minSize, strict: false }];
    search: for (const { floor, strict } of passes) {
      for (let size = style.size; size >= floor - 1e-6; size -= step) {
        const b = at(size);
        if (heightOk(b) && !broken(text, b.lines) && (!strict || b.lines.length === paragraphs)) {
          chosen = b;
          fits = true;
          break search;
        }
        chosen = b;
        fits = false;
      }
    }
  }

  const { size, leading } = chosen;
  const measure = (line: string) => measureText(line, size, style.face, { tracking });
  let wrapped = chosen.lines;
  if (box.balance && fits && paragraphs === 1 && wrapped.length > 1) {
    const even = balance(wrapped.join(' ').split(' '), wrapped.length, box.maxWidth, measure);
    if (even.length > 0) wrapped = even;
  }
  const lines = wrapped.map((line, i): TypeLine => ({
    text: line,
    x: -inkLeft(line, size, style.face),
    baseline: capHeight * size + i * leading * size,
  }));
  const width = Math.max(0, ...lines.map((l) => l.x + measure(l.text)));
  return { face: style.face, size, tracking, lines, width, height: chosen.height, fits };
}
