import opentype from 'opentype.js';
import { fontBytes, type Face } from './fonts.ts';

/**
 * Text is turned into outlines here, once, and drawn as <path>. resvg and a
 * browser then fill exactly the same curves, so neither needs the fonts and
 * their text engines can't disagree about spacing.
 */
export interface ShapeOptions {
  /** Extra space between letters, in em. */
  tracking?: number;
  /** Use fixed-width figures, so columns of numbers line up. */
  tabular?: boolean;
}

interface LoadedFont {
  font: opentype.Font;
  tabular: Map<number, number>;
}

const fonts = new Map<Face, LoadedFont>();

function load(face: Face): LoadedFont {
  let entry = fonts.get(face);
  if (!entry) {
    const font = opentype.parse(fontBytes(face));
    // `substitution` is missing from the published types.
    const { substitution } = font as unknown as { substitution: { getSingle(tag: string): { sub: number; by: number }[] | undefined } };
    entry = { font, tabular: new Map((substitution.getSingle('tnum') ?? []).map((s) => [s.sub, s.by])) };
    fonts.set(face, entry);
  }
  return entry;
}

/** A Map that forgets everything once it is full; plenty for per-string caches. */
class BoundedCache<V> {
  private readonly map = new Map<string, V>();
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  get(key: string, make: () => V): V {
    const hit = this.map.get(key);
    if (hit !== undefined) return hit;
    const value = make();
    if (this.map.size >= this.max) this.map.clear();
    this.map.set(key, value);
    return value;
  }
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Split text into user-perceived characters (keeps emoji and combining marks intact). */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

const hasGlyphs = (cluster: string, font: opentype.Font): boolean =>
  Array.from(cluster).every((ch) => /\s/.test(ch) || font.charToGlyphIndex(ch) > 0);

/** Characters in `text` the face can't draw, without duplicates. Emoji are the usual case. */
export function missingGlyphs(text: string, face: Face): string[] {
  const { font } = load(face);
  return [...new Set(graphemes(text.normalize('NFC')).filter((g) => !hasGlyphs(g, font)))];
}

const drawable = new BoundedCache<string>(4_000);

/** `text` without the characters the face can't draw. They would otherwise come out as empty boxes. */
export function dropMissing(text: string, face: Face): string {
  return drawable.get(`${face}|${text}`, () => {
    const { font } = load(face);
    const normal = text.normalize('NFC');
    const clusters = graphemes(normal);
    return clusters.every((g) => hasGlyphs(g, font)) ? normal : clusters.filter((g) => hasGlyphs(g, font)).join('');
  });
}

interface Run {
  glyphs: { glyph: opentype.Glyph; x: number }[];
  advance: number;
}

const runs = new BoundedCache<Run>(8_000);

/** Glyphs and their positions in font units: cmap, tabular figures, kerning, tracking. */
function run(text: string, face: Face, { tracking = 0, tabular = false }: ShapeOptions): Run {
  return runs.get(`${face}|${tracking}|${tabular ? 't' : ''}|${text}`, () => {
    const { font, tabular: figures } = load(face);
    const glyphs: Run['glyphs'] = [];
    let x = 0;
    let prev: opentype.Glyph | undefined;
    for (const ch of dropMissing(text, face)) {
      let index = font.charToGlyphIndex(ch);
      if (tabular) index = figures.get(index) ?? index;
      const glyph = font.glyphs.get(index);
      if (prev) x += font.getKerningValue(prev, glyph) + tracking * font.unitsPerEm;
      glyphs.push({ glyph, x });
      x += glyph.advanceWidth ?? 0;
      prev = glyph;
    }
    return { glyphs, advance: x };
  });
}

/** Advance width of `text` in px. */
export function advance(text: string, size: number, face: Face, opts: ShapeOptions = {}): number {
  const { font } = load(face);
  return (run(text, face, opts).advance / font.unitsPerEm) * size;
}

/** Gap between the origin and the first glyph's ink, in px. Subtract it to align letters to a margin optically. */
export function inkLeft(text: string, size: number, face: Face): number {
  const { font } = load(face);
  const first = run(text, face, {}).glyphs[0]?.glyph;
  return first ? ((first.getMetrics().xMin || 0) / font.unitsPerEm) * size : 0;
}

/** Height of the tallest glyph above the baseline, in em. */
export function inkTop(text: string, face: Face): number {
  const { font } = load(face);
  return Math.max(0, ...run(text, face, {}).glyphs.map(({ glyph }) => glyph.getMetrics().yMax || 0)) / font.unitsPerEm;
}

const paths = new BoundedCache<string>(4_000);

/** SVG path data for a line of text with its baseline origin at (0, 0). */
export function outline(text: string, size: number, face: Face, opts: ShapeOptions = {}): string {
  return paths.get(`${face}|${size}|${opts.tracking ?? 0}|${opts.tabular ? 't' : ''}|${text}`, () => {
    const scale = size / load(face).font.unitsPerEm;
    return run(text, face, opts)
      .glyphs.map(({ glyph, x }) => glyph.getPath(x * scale, 0, size).toPathData(2))
      .join('');
  });
}

export interface FaceMetrics {
  ascent: number;
  descent: number;
  capHeight: number;
}

/** Vertical metrics in em (all positive). */
export function faceMetrics(face: Face): FaceMetrics {
  const { font } = load(face);
  const em = font.unitsPerEm;
  const os2 = font.tables['os2'] as unknown as { sCapHeight: number };
  return { ascent: font.ascender / em, descent: -font.descender / em, capHeight: os2.sCapHeight / em };
}
