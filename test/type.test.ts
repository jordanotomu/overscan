import { describe, expect, it } from 'vitest';
import { typeStyle } from '../src/design/frame.ts';
import { measureText } from '../src/text/measure.ts';
import { dropMissing, missingGlyphs, outline } from '../src/text/shape.ts';
import { setType } from '../src/text/type.ts';

const display = typeStyle('display', 1);
const text = typeStyle('text', 1);

describe('setType', () => {
  it('keeps the full size when the text fits, measured from cap height to baseline', () => {
    const b = setType('Six\nmiles', display, { maxWidth: 972 });
    expect(b.size).toBe(270);
    expect(b.lines.map((l) => l.text)).toEqual(['Six', 'miles']);
    expect(b.lines[0]?.baseline).toBeCloseTo(0.686 * 270);
    expect(b.height).toBeCloseTo(b.lines[1]?.baseline ?? 0);
  });

  it('shrinks instead of splitting a long word', () => {
    const b = setType('Uncharacteristically long', display, { maxWidth: 972 });
    expect(b.fits).toBe(true);
    expect(b.size).toBeLessThan(270);
    expect(b.lines[0]?.text).toBe('Uncharacteristically');
  });

  it('balances lines, so a caption never ends on one stranded word', () => {
    const b = setType('Got here before the trains did.', text, { maxWidth: 972, balance: true });
    expect(b.lines.map((l) => l.text)).toEqual(['Got here before', 'the trains did.']);
  });

  it('keeps the breaks the author typed', () => {
    const b = setType('one\ntwo three', text, { maxWidth: 972, balance: true });
    expect(b.lines.map((l) => l.text)).toEqual(['one', 'two three']);
  });

  it('opens the leading when a line starts with accented capitals', () => {
    const gap = (t: string) => {
      const [a, b] = setType(t, display, { maxWidth: 972 }).lines;
      return (b?.baseline ?? 0) - (a?.baseline ?? 0);
    };
    expect(gap('Ca\nEn')).toBeCloseTo(270 * 0.84);
    expect(gap('Ça\nÉn')).toBeGreaterThan(270);
  });

  it('says when nothing fits', () => {
    expect(setType('word '.repeat(80), display, { maxWidth: 972, maxHeight: 600 }).fits).toBe(false);
  });
});

describe('glyphs', () => {
  it('finds characters the fonts cannot draw and leaves them out', () => {
    expect(missingGlyphs('hi 👩‍👩‍👧 there 東', 600)).toEqual(['👩‍👩‍👧', '東']);
    expect(missingGlyphs('Ça va, Ångström — “ok” $5 → €4', 600)).toEqual([]);
    expect(dropMissing('ok 👍', 600)).toBe('ok ');
    expect(outline('👍', 80, 600)).toBe('');
    expect(measureText('a👍b', 80, 600)).toBe(measureText('ab', 80, 600));
  });

  it('a dropped emoji does not push the text to its smallest size', () => {
    expect(setType('Done👍 already', text, { maxWidth: 972 }).size).toBe(text.size);
  });

  it('sets tabular figures to one width', () => {
    const w = (s: string) => measureText(s, 100, 600, { tabular: true });
    expect(w('111')).toBeCloseTo(w('888'));
    expect(measureText('111', 100, 600)).toBeLessThan(w('111'));
  });
});
