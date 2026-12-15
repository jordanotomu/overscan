import { describe, expect, it } from 'vitest';
import { compileClip, type CompiledClip } from '../src/compile.ts';
import { valueAt } from '../src/data/series.ts';
import { parseTime } from '../src/data/time.ts';
import { loadClipFile } from '../src/node/load.ts';
import { lintClip } from '../src/scene/lint.ts';
import type { ChartLayout } from '../src/scenes/chart/layout.ts';

const T = (text: string) => parseTime(text, 'America/Chicago');
const value = (layout: ChartLayout, time: string) => valueAt(layout.series, T(time)) ?? NaN;
const open = async (name: string): Promise<CompiledClip> => {
  const baseDir = new URL('../examples/', import.meta.url).pathname;
  return compileClip(await loadClipFile(`${baseDir}${name}.json`), { baseDir });
};

/** Numbers in captions, checked against the data. The other claims are sourced in examples/README.md. */
describe('examples', () => {
  it.each(['blackout', 'eclipse'])('%s has no warnings', async (name) => {
    expect(lintClip(await open(name))).toEqual([]);
  });

  it('the blackout’s numbers come from its data', async () => {
    const layout = (await open('blackout')).scenes[0]?.layout as ChartLayout;
    const peak = value(layout, '2021-02-14T19:30');
    expect(peak).toBe(Math.max(...layout.series.v.map(Number)));
    expect(peak).toBe(69.692);
    // "More than a third of the power, gone in a day": 24 hours after the peak.
    expect(1 - value(layout, '2021-02-15T19:30') / peak).toBeGreaterThan(1 / 3);
  });

  it('the eclipse’s numbers come from its data', async () => {
    const layout = (await open('eclipse')).scenes[0]?.layout as ChartLayout;
    const [before, low] = [value(layout, '2024-04-08T12:22:30'), value(layout, '2024-04-08T13:37:30')];
    expect(Math.round((1 - low / before) * 100)).toBe(92); // "92% of it, gone in 75 minutes"
    expect(value(layout, '2024-04-08T14:52:30')).toBeGreaterThan(before); // "75 minutes later, it's back"
  });
});
