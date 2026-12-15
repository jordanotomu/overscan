import { describe, expect, it } from 'vitest';
import { connected, parseSeries, valueAt } from '../src/data/series.ts';
import { formatTime, fromWall, HOUR, momentLabel, parseTime, rangeLabel, ticksBetween } from '../src/data/time.ts';
import { layoutClip } from '../src/layout.ts';
import { renderFrameSvg } from '../src/render/frame.ts';
import { lintClip } from '../src/scene/lint.ts';
import { parseClip, SceneValidationError } from '../src/scene/validate.ts';
import { arrivalAt, prepareCamera, viewAt } from '../src/scenes/chart/camera.ts';
import { captionAt, formatValue, type ChartLayout } from '../src/scenes/chart/layout.ts';
import { visibleRuns, xOf } from '../src/scenes/chart/render.ts';

const ZONE = 'America/Chicago';
const T = (text: string) => parseTime(text, ZONE);

describe('times', () => {
  it('reads local times with the offset that was in force', () => {
    expect(T('2021-02-14T19:30')).toBe(Date.UTC(2021, 1, 15, 1, 30));
    expect(T('2021-07-14T19:30')).toBe(Date.UTC(2021, 6, 15, 0, 30));
    expect(T('2021-02-14T19:30-06:00')).toBe(T('2021-02-14T19:30'));
    expect(T('2021-02')).toBe(T('2021-02-01T00:00'));
  });

  it('refuses the hour that clocks skip in spring', () => {
    expect(() => T('2024-03-10T02:30')).toThrow(/clocks skipped/);
    expect(T('2024-03-10T03:00') - T('2024-03-10T01:00')).toBe(HOUR);
  });

  it('tells the two 1 am hours in autumn apart by their order', () => {
    const [first = 0, second = 0] = fromWall(Date.UTC(2024, 10, 3, 1), ZONE);
    expect(second - first).toBe(HOUR);
    expect(parseTime('2024-11-03T01:00', ZONE)).toBe(first);
    expect(parseTime('2024-11-03T01:00', ZONE, first)).toBe(second);
    expect([first, second].map((t) => formatTime(t, ZONE))).toEqual(['2024-11-03T01:00-05:00', '2024-11-03T01:00-06:00']);
  });

  it('rejects dates that are not on the calendar', () => {
    for (const bad of ['2021-02-30', '2021-13-01', '2021-02-14T25:00', 'yesterday']) expect(() => T(bad), bad).toThrow();
  });

  it('labels the interval a moment falls in', () => {
    expect(momentLabel(T('2021-02-14T19:30'), ZONE, HOUR)).toBe('Sunday, 7 pm');
    expect(momentLabel(T('2021-02-15T00:10'), ZONE, HOUR)).toBe('Monday, 12 am');
    expect(momentLabel(T('2024-04-08T13:37:30'), ZONE, HOUR / 4)).toBe('Monday, 1:30 pm');
    expect(momentLabel(T('2024-04-08'), ZONE, 24 * HOUR)).toBe('April 8, 2024');
    expect(rangeLabel(T('2021-02-13'), T('2021-02-20'), ZONE, HOUR)).toBe('February 13 to 19, 2021');
    expect(rangeLabel(T('2021-02-27'), T('2021-03-02T12:00'), ZONE, HOUR)).toBe('February 27 to March 2, 2021');
  });
});

describe('time axis', () => {
  const labels = (from: string, to: string, gap: number) => ticksBetween(T(from), T(to), ZONE, gap).map((t) => t.label);

  it('puts hour labels on round local hours, with the day at midnight', () => {
    expect(labels('2021-02-14T17:30', '2021-02-15T06:30', 2 * HOUR)).toEqual(['3 pm', '6 pm', '9 pm', 'Mon', '3 am', '6 am']);
  });

  it('keeps labels on the clock across both daylight-saving changes', () => {
    const spring = ticksBetween(T('2024-03-10T00:00'), T('2024-03-10T06:00'), ZONE, HOUR);
    expect(spring.map((t) => t.label)).toEqual(['Sun', '1 am', '3 am', '4 am', '5 am', '6 am']);
    expect(spring.every((t, i) => i === 0 || t.at - (spring[i - 1]?.at ?? 0) === HOUR)).toBe(true);
    const autumn = ticksBetween(T('2024-11-03T00:00'), T('2024-11-03T06:00'), ZONE, 3 * HOUR);
    expect(autumn.map((t) => [t.label, (t.at - T('2024-11-03T00:00')) / HOUR])).toEqual([['Sun', 0], ['3 am', 4], ['6 am', 7]]);
  });

  it('centers the names of days, months and years in what they name', () => {
    const [sunday] = ticksBetween(T('2024-03-10T06:00'), T('2024-03-11T06:00'), ZONE, 20 * HOUR);
    expect(sunday?.label).toBe('Sun');
    expect(((sunday?.at ?? 0) - T('2024-03-10')) / HOUR).toBe(11.5); // half of a 23-hour day
    expect(labels('2023-11-15', '2024-02-15', 20 * 24 * HOUR)).toEqual(['Nov', 'Dec', '2024', 'Feb']);
    expect(labels('2020-06-01', '2023-06-01', 200 * 24 * HOUR)).toEqual(['2020', '2021', '2022', '2023']);
  });

  it('maps time to pixels from the front of the line', () => {
    const view = { time: T('2021-02-14T20:00'), span: 20 * HOUR, head: 0.75 };
    expect(xOf(view, 1000, view.time)).toBe(750);
    expect(xOf(view, 1000, view.time - 15 * HOUR)).toBe(0);
  });
});

describe('data files', () => {
  const series = (text: string) => parseSeries(text, { zone: ZONE });

  it('reads CSV with notes, quotes and named columns, and JSON pairs or objects', () => {
    const csv = '# a note\ntime,"name, long",gw\n2021-02-14T00:00,"a ""b""",1\n2021-02-14T01:00,c,2.5\n';
    expect(parseSeries(csv, { zone: ZONE, y: 'gw' }).v).toEqual([1, 2.5]);
    expect(series('[[1613109600, 1], [1613113200, 2]]').t[0]).toBe(1613109600000);
    expect(parseSeries('[{"t":2019,"n":4},{"t":2020,"n":5}]', { zone: 'UTC' }).t[1]).toBe(Date.UTC(2020, 0));
  });

  it('keeps missing values and missing rows as gaps', () => {
    const s = series('time,v\n2021-01-01T00:00,1\n2021-01-01T01:00,\n2021-01-01T02:00,3\n2021-01-01T03:00,5\n2021-01-01T09:00,7\n2021-01-01T10:00,8\n');
    expect(s.v[1]).toBeNull();
    expect([0, 1, 2, 3, 4].map((i) => connected(s, i))).toEqual([false, false, true, false, true]);
    const at = (h: string) => valueAt(s, T(`2021-01-01T${h}`));
    expect([at('00:00'), at('00:30'), at('01:00'), at('02:30'), at('06:00'), at('09:30')]).toEqual([1, null, null, 4, null, 7.5]);
    const view = { time: T('2021-01-01T10:00'), span: 12 * HOUR, head: 1 };
    expect(visibleRuns(s, view, 1200, (v) => v).map((run) => run.length)).toEqual([2, 2]);
  });

  it('has no gap at a daylight-saving change', () => {
    const s = series('time,v\n2024-03-10T00:00,1\n2024-03-10T01:00,2\n2024-03-10T03:00,3\n2024-03-10T04:00,4\n');
    expect(new Set(s.t.slice(1).map((t, i) => t - (s.t[i] ?? 0)))).toEqual(new Set([HOUR]));
    expect(series('time,v\n2024-11-03T00:00,1\n2024-11-03T01:00,2\n2024-11-03T01:00,3\n2024-11-03T02:00,4\n').t[3]).toBe(T('2024-11-03T02:00'));
  });

  it('names the line that is wrong', () => {
    expect(() => series('# note\ntime,v\n2021-01-01,1\n2021-01-02,lots\n')).toThrow('line 4: "lots" is not a number');
    expect(() => series('time,v\n2021-01-02,1\n2021-01-01,2\n')).toThrow(/line 3: .* doesn’t come after/);
    expect(() => parseSeries('time,v\n2021-01-01,1\n2021-01-02,2\n', { zone: ZONE, y: 'gw' })).toThrow('no column called "gw"; the file has time, v');
  });

  it('keeps every peak when there are more points than pixels', () => {
    const t = Array.from({ length: 10_000 }, (_, i) => i * 1000);
    const s = { t, v: t.map((_, i) => (i === 5003 ? 99 : i % 2)), step: 1000 };
    const [run = []] = visibleRuns(s, { time: 9_999_000, span: 10_000_000, head: 1 }, 100, (v) => v);
    expect(run.length).toBeLessThan(210);
    expect(Math.max(...run.map(([, y]) => y))).toBe(99);
  });
});

describe('camera', () => {
  const keys = [
    { at: 0, time: 0, span: 10, head: 0.7 },
    { at: 2, time: 100, span: 10, head: 0.7 },
    { at: 4, time: 100, span: 10, head: 0.7 },
    { at: 5, time: 130, span: 40, head: 1 },
  ];
  const camera = prepareCamera(keys, 8);

  it('passes through every key and holds after the last', () => {
    for (const { at, ...view } of keys) {
      const seen = viewAt(camera, at);
      expect(seen.time).toBeCloseTo(view.time);
      expect(seen.span).toBeCloseTo(view.span);
      expect(seen.head).toBeCloseTo(view.head);
    }
    expect(viewAt(camera, 7.9)).toEqual(viewAt(camera, 5));
  });

  it('never runs backwards, overshoots or drifts during a hold', () => {
    let last = -1;
    for (let s = 0; s <= 8; s += 1 / 60) {
      const { time, span, head } = viewAt(camera, s);
      expect(time).toBeGreaterThanOrEqual(last - 1e-9);
      expect(span).toBeLessThanOrEqual(40 + 1e-9);
      expect(span).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(head).toBeLessThanOrEqual(1 + 1e-9);
      last = time;
    }
    expect(viewAt(camera, 3).time).toBeCloseTo(100);
  });

  it('slows into a stop', () => {
    const speed = (s: number) => viewAt(camera, s + 0.01).time - viewAt(camera, s).time;
    expect(speed(1.95)).toBeLessThan(speed(1) / 4);
  });

  it('finds when the line first reaches a time', () => {
    const far = prepareCamera(keys.map((k) => ({ ...k, time: k.time * HOUR })), 8);
    expect(arrivalAt(far, 100 * HOUR)).toBe(2);
    expect(viewAt(far, arrivalAt(far, 40 * HOUR) ?? 0).time / HOUR).toBeCloseTo(40);
    expect(arrivalAt(far, 131 * HOUR)).toBeUndefined();
  });
});

const csv = ['time,v', ...Array.from({ length: 48 }, (_, i) => `2021-02-${14 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00,${50 + (i % 24)}`)].join('\n');
const scene = (extra: object = {}) => ({
  type: 'chart',
  duration: 10,
  data: 'a.csv',
  timeZone: ZONE,
  source: 'Test',
  camera: [
    { at: 0, time: '2021-02-14T12:00', span: 12 },
    { at: 5, time: '2021-02-15T12:00', span: 12 },
  ],
  ...extra,
});
const compile = (extra?: object, text = csv) =>
  layoutClip(parseClip({ scenes: [scene(extra)] }), { image: () => ({ href: '', width: 1, height: 1 }), data: () => text });
const layoutOf = (extra?: object, text?: string) => compile(extra, text).scenes[0]?.layout as ChartLayout;
const problems = (extra?: object, text?: string) => {
  try {
    compile(extra, text);
    return [];
  } catch (err) {
    if (!(err instanceof SceneValidationError)) throw err;
    return err.issues.map((i) => `${i.path}: ${i.message}`);
  }
};

describe('chart scene', () => {
  it('appears on the frame the line reaches a caption’s time, and gives way to the next', () => {
    const layout = layoutOf({
      captions: [
        { time: '2021-02-15T12:00', text: 'last', delay: 2 },
        { time: '2021-02-14T12:00', text: 'first', hold: 1 },
        { time: '2021-02-15T12:00', text: 'arrived' },
      ],
    });
    expect(layout.captions.map(({ index, start, end }) => [index, start, end])).toEqual([[1, 0, 1], [2, 5, 7], [0, 7, 10]]);
    const on = (f: number) => captionAt(layout, f / 30, 30)?.index;
    expect([on(0), on(29), on(30), on(149), on(150), on(209), on(210), on(299)]).toEqual([1, 1, undefined, undefined, 2, 2, 0, 0]);
  });

  it('starts at zero and fits everything the camera shows', () => {
    const layout = layoutOf();
    expect(layout.min).toBe(0);
    expect(layout.max).toBeGreaterThan(73);
    expect(problems({ max: 60 })).toEqual(['scenes[0].max: the data goes up to 73.0']);
    expect(problems({ min: 55 })[0]).toContain('scenes[0].min: the data goes down to');
  });

  it('points at the setting that disagrees with the data', () => {
    expect(problems({ camera: [{ at: 0, time: '2021-02-20', span: 5 }] })[0]).toMatch(/^scenes\[0\]\.camera\[0\]\.time: outside the data/);
    expect(problems({ captions: [{ time: '2021-02-15T20:00', text: 'x' }] })[0]).toMatch(/captions\[0\]\.time: the line stops before this/);
    expect(problems({ camera: [{ at: 0, time: '2021-02-15', span: 5 }, { at: 3, time: '2021-02-14T12:00', span: 5 }] })[0]).toContain('only runs forwards');
    expect(problems({ y: 'gw' })).toEqual(['scenes[0].y: no column called "gw"; the file has time, v']);
    expect(problems({}, 'time,v\n2021-02-14,x\n2021-02-15,2')).toEqual(['scenes[0].data: line 2: "x" is not a number']);
    expect(problems({ layout: 'inside', mark: 'line' })).toEqual(['scenes[0].layout: words can only go inside a filled area']);
  });

  it('says "No data" in a gap instead of inventing a number', () => {
    const gap = csv.replace('2021-02-14T12:00,62', '2021-02-14T12:00,');
    const frame = (text: string) => renderFrameSvg(compile({}, text), 0);
    expect(frame(gap)).not.toContain('<circle');
    expect(frame(csv)).toContain('<circle');
  });

  it('warns about captions too short to read, words on the line, and no source', () => {
    const warn = (extra: object, text?: string) => lintClip(compile(extra, text)).map((i) => `${i.path}: ${i.message}`);
    expect(warn({ captions: [{ time: '2021-02-14T12:00', text: 'ten words that nobody can read in half a second', hold: 0.5 }] })[0]).toMatch(/captions\[0\]\.text: on screen for 0\.5 s/);
    expect(warn({ source: undefined })).toEqual(['scenes[0].source: say who published the data']);
    expect(warn({ layout: 'inside' })).toEqual([]);
    expect(warn({ layout: 'inside' }, csv.replace('T11:00,61', 'T11:00,5'))[0]).toContain('touches the line');
    expect(warn({ min: 40 })[0]).toContain('doesn’t start at 0');
  });

  it('writes numbers with separators and a real minus', () => {
    expect([formatValue(1234567.89, 1), formatValue(-3, 0), formatValue(-0.01, 1), formatValue(999, 0)]).toEqual(['1,234,567.9', '−3', '0.0', '999']);
  });
});
