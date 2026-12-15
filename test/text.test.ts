import { describe, expect, it } from 'vitest';
import { layoutTextBlock } from '../src/text/block.ts';
import { baselineOffset, fontMetrics, maxLineWidth, measureText, wrapText } from '../src/text/measure.ts';

describe('text measurement', () => {
  it('measures with the metrics of the bundled font', () => {
    const w = measureText('Hello world', 40, 400);
    expect(w).toBeGreaterThan(150);
    expect(w).toBeLessThan(260);
    // Width scales linearly with font size.
    expect(measureText('Hello world', 80, 400)).toBeCloseTo(w * 2, 6);
    // Heavier weights are wider.
    expect(measureText('Hello world', 40, 800)).toBeGreaterThan(w);
    expect(measureText('', 40, 400)).toBe(0);
  });

  it('centers a line box around the glyph box', () => {
    const { ascent, descent } = fontMetrics(100);
    expect(ascent).toBeGreaterThan(descent);
    const b = baselineOffset(100, 150);
    expect(b - ascent).toBeCloseTo(150 - (b + descent), 6);
  });
});

describe('wrapText', () => {
  const size = 40;
  const sentence = 'The quick brown fox jumps over the lazy dog and keeps on running';

  it('keeps short text on one line', () => {
    expect(wrapText('short text', 1000, size, 400)).toEqual(['short text']);
  });

  it('never exceeds the max width and preserves every word in order', () => {
    for (const max of [200, 333, 500]) {
      const lines = wrapText(sentence, max, size, 400);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) expect(measureText(line, size, 400)).toBeLessThanOrEqual(max);
      expect(lines.join(' ')).toBe(sentence);
    }
  });

  it('is greedy: the next word would not have fit on the previous line', () => {
    const max = 300;
    const lines = wrapText(sentence, max, size, 400);
    for (let i = 0; i < lines.length - 1; i++) {
      const nextWord = (lines[i + 1] as string).split(' ')[0] as string;
      expect(measureText(`${lines[i] as string} ${nextWord}`, size, 400)).toBeGreaterThan(max);
    }
  });

  it('honors explicit newlines and keeps blank lines', () => {
    expect(wrapText('one\n\ntwo', 1000, size, 400)).toEqual(['one', '', 'two']);
  });

  it('collapses runs of whitespace', () => {
    expect(wrapText('a    b \t c', 1000, size, 400)).toEqual(['a b c']);
  });

  it('hard-breaks words longer than a line', () => {
    const long = 'supercalifragilisticexpialidocious';
    const lines = wrapText(`x ${long} y`, 200, size, 400);
    expect(lines.join('').replace(/ /g, '')).toBe(`x${long}y`);
    for (const line of lines) expect(measureText(line, size, 400)).toBeLessThanOrEqual(200);
    expect(lines.length).toBeGreaterThanOrEqual(3);
  });

  it('reports the widest line', () => {
    const lines = ['a', 'much longer line', 'mid line'];
    expect(maxLineWidth(lines, size, 400)).toBe(measureText('much longer line', size, 400));
  });
});

describe('layoutTextBlock', () => {
  it('auto-fits: shrinks the font until the block fits', () => {
    const big = layoutTextBlock('Hi', { maxWidth: 900, weight: 800, maxSize: 150, minSize: 40, maxHeight: 900 });
    expect(big.size).toBe(150);
    const long = layoutTextBlock('A considerably longer caption that needs to wrap over several lines to fit', {
      maxWidth: 900,
      weight: 800,
      maxSize: 150,
      minSize: 40,
      maxHeight: 500,
      maxLines: 6,
    });
    expect(long.size).toBeLessThan(150);
    expect(long.height).toBeLessThanOrEqual(500);
    expect(long.lines.length).toBeLessThanOrEqual(6);
  });

  it('positions words left-to-right and flags highlights case-insensitively', () => {
    const block = layoutTextBlock('Ship it, Today!', { maxWidth: 2000, weight: 800, size: 60, highlight: ['today'] });
    expect(block.words.map((w) => w.text)).toEqual(['Ship', 'it,', 'Today!']);
    expect(block.words.map((w) => w.highlight)).toEqual([false, false, true]);
    const xs = block.words.map((w) => w.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // Centered: equal space either side of the line.
    const first = block.words[0];
    expect(first?.x).toBeCloseTo((2000 - block.width) / 2, 6);
  });
});
