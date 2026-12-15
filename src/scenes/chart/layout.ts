import { chartStyle, frameGrid, CHART, typeStyle, type FrameGrid } from '../../design/frame.ts';
import { DataError, indexBefore, parseSeries, type Series } from '../../data/series.ts';
import { formatTime, HOUR, parseTime } from '../../data/time.ts';
import type { ChartSceneSpec } from '../../scene/schema.ts';
import { advance, faceMetrics } from '../../text/shape.ts';
import { setType, type TypeBlock } from '../../text/type.ts';
import { arrivalAt, prepareCamera, viewAt, type Camera } from './camera.ts';

export interface ChartCaptionLayout {
  /** Which caption in the scene file this is. */
  index: number;
  /** Seconds into the scene, end exclusive. */
  start: number;
  end: number;
  block: TypeBlock;
  /** Top of the first line's capitals. */
  y: number;
  display: boolean;
}

export interface ChartLayout {
  grid: FrameGrid;
  series: Series;
  camera: Camera;
  /** Values at the bottom and top of the plot, and where those are. */
  min: number;
  max: number;
  base: number;
  top: number;
  header?: TypeBlock;
  /** Baselines. */
  momentY: number;
  numberY: number;
  axisY: number;
  numberSize: number;
  /** In the order they appear. */
  captions: ChartCaptionLayout[];
  /** Seconds at which the reference line appears. */
  referenceAt: number;
}

export interface ChartIssue {
  path: string;
  message: string;
}

export type ChartResult = { ok: true; layout: ChartLayout } | { ok: false; issues: ChartIssue[] };

/** The number as it is written on screen. */
export function formatValue(value: number, decimals: number): string {
  const text = Math.abs(value).toFixed(decimals);
  const [whole = '', rest] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return `${value < 0 && Number(text) !== 0 ? '−' : ''}${grouped}${rest ? `.${rest}` : ''}`;
}

const parsed = new Map<string, Series>();

/** The studio lays a chart out again on every edit; its file rarely changes. */
function readSeries(text: string, spec: ChartSceneSpec): Series {
  const key = JSON.stringify([spec.timeZone, spec.x, spec.y]) + text;
  let series = parsed.get(key);
  if (!series) {
    series = parseSeries(text, { zone: spec.timeZone, x: spec.x, y: spec.y });
    if (parsed.size >= 8) parsed.clear();
    parsed.set(key, series);
  }
  return series;
}

/** Check a chart against its data and place everything that doesn't move. */
export function layoutChart(spec: ChartSceneSpec, text: string, width: number, height: number): ChartResult {
  const issues: ChartIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, message });
  const zone = spec.timeZone;

  let series: Series;
  try {
    series = readSeries(text, spec);
  } catch (err) {
    if (!(err instanceof DataError)) throw err;
    return { ok: false, issues: [{ path: err.field === 'data' || spec[err.field] === undefined ? 'data' : err.field, message: err.message }] };
  }
  const first = series.t[0] ?? 0;
  const last = series.t[series.t.length - 1] ?? 0;

  const readTime = (value: string, path: string): number => {
    try {
      return parseTime(value, zone);
    } catch (err) {
      fail(path, (err as Error).message);
      return NaN;
    }
  };
  const within = (time: number, path: string) => {
    if (time < first || time > last) fail(path, `outside the data, which runs from ${formatTime(first, zone)} to ${formatTime(last, zone)}`);
  };

  const keys = spec.camera.map((key, i) => {
    const time = readTime(key.time, `camera[${i}].time`);
    within(time, `camera[${i}].time`);
    return { at: key.at, time, span: key.span * HOUR, head: key.head };
  });
  keys.forEach((key, i) => {
    const prev = keys[i - 1];
    if (key.at > spec.duration) fail(`camera[${i}].at`, 'after the scene has ended');
    if (!prev) return;
    if (key.at <= prev.at) fail(`camera[${i}].at`, 'has to come after the camera move before it');
    if (key.time < prev.time) fail(`camera[${i}].time`, 'is earlier than the camera move before it; the line only runs forwards');
  });
  if (issues.length > 0) return { ok: false, issues };
  const camera = prepareCamera(keys, spec.duration);

  // The scale covers everything the camera shows, so the line can't leave the plot.
  const from = Math.min(...keys.map((k) => k.time - k.head * k.span));
  const to = keys[keys.length - 1]?.time ?? last;
  const shown = series.v.slice(Math.max(0, indexBefore(series.t, from)), indexBefore(series.t, to) + 2).filter((v) => v !== null);
  const [low, high] = [Math.min(...shown), Math.max(...shown)];
  if (shown.length === 0) fail('data', 'has no values where the camera looks');
  const max = spec.max ?? Math.max(high, spec.reference?.value ?? high) + (high - spec.min) * 0.04;
  if (shown.length > 0 && low < spec.min) fail('min', `the data goes down to ${formatValue(low, spec.decimals)}`);
  if (shown.length > 0 && high > max) fail('max', `the data goes up to ${formatValue(high, spec.decimals)}`);
  if (max <= spec.min) fail('max', 'has to be above the bottom of the plot');
  if (spec.layout === 'inside' && spec.mark === 'line') fail('layout', 'words can only go inside a filled area');

  const reaches = (time: number, path: string): number => {
    const at = arrivalAt(camera, time);
    if (at === undefined) fail(path, `the line stops before this, at ${formatTime(to, zone)}`);
    else if (at === 0 && time < (keys[0]?.time ?? 0)) fail(path, `the line starts after this, at ${formatTime(keys[0]?.time ?? 0, zone)}`);
    return at ?? 0;
  };
  const starts = spec.captions.map((caption, i) => {
    const time = readTime(caption.time, `captions[${i}].time`);
    return Number.isNaN(time) ? 0 : reaches(time, `captions[${i}].time`) + caption.delay;
  });
  let referenceAt = 0;
  if (spec.reference?.from !== undefined) {
    const time = readTime(spec.reference.from, 'reference.from');
    if (!Number.isNaN(time)) referenceAt = reaches(time, 'reference.from');
  }
  if (issues.length > 0) return { ok: false, issues };

  // ---- where things stand
  const grid = frameGrid(width, height);
  const { scale, left, measure } = grid;
  const px = (v: number) => v * scale;
  const inside = spec.layout === 'inside';
  const cap = (size: number, face: TypeBlock['face']) => faceMetrics(face).capHeight * size;
  const moment = chartStyle('moment', scale);
  const heading = [spec.title, spec.source && `Data: ${spec.source}`].filter(Boolean).join('. ');
  const header = heading ? setType(heading, typeStyle('label', scale), { maxWidth: measure }) : undefined;
  const momentY = grid.top + (header ? header.height + px(34) : 0) + cap(moment.size, moment.face);

  // The number keeps one size for the whole scene: the one at which the longest value fits.
  const number = chartStyle('number', scale);
  const unit = chartStyle('unit', scale);
  const head = Math.min(...keys.map((k) => k.head));
  const room = (inside ? head * width - left - px(36) : measure) - (spec.unit ? advance(spec.unit, unit.size, unit.face) + px(18) : 0);
  const widest = Math.max(...[spec.min, low, high].map((v) => advance(formatValue(v, spec.decimals), 1, number.face, { tabular: true })));
  const numberSize = Math.min(number.size, room / widest);
  const numberY = inside ? grid.bottom - px(368) : momentY + px(58) + cap(numberSize, number.face);

  const captionTop = (spec.readout ? numberY : inside ? numberY - px(120) : momentY) + px(56);
  const captionRoom = px(222);
  const top = inside ? momentY + px(84) : (spec.readout ? numberY : momentY) + px(56) + captionRoom + px(50);
  const base = inside ? height : grid.bottom - px(64);

  const order = starts.map((start, index) => ({ start, index })).sort((a, b) => a.start - b.start || a.index - b.index);
  const captions = order.map(({ start, index }, i): ChartCaptionLayout => {
    const caption = spec.captions[index] as ChartSceneSpec['captions'][number];
    const end = Math.min(spec.duration, order[i + 1]?.start ?? Infinity, start + (caption.hold ?? Infinity));
    const display = caption.style === 'display';
    // Inside the area, words have to end before the front of the line does.
    let narrow = 1;
    if (inside) for (let s = start; s <= end; s += 0.1) narrow = Math.min(narrow, viewAt(camera, s).head);
    const maxWidth = narrow > 0.98 ? measure : narrow * width - left - px(36);
    const block = setType(caption.text, chartStyle(display ? 'closing' : 'caption', scale), {
      maxWidth,
      maxHeight: display ? px(420) : captionRoom,
      balance: true,
    });
    const y = !display ? captionTop : inside ? grid.bottom - px(112) - block.height : momentY + px(64);
    return { index, start, end, block, y, display };
  });

  return {
    ok: true,
    layout: {
      grid,
      series,
      camera,
      min: spec.min,
      max,
      base,
      top,
      ...(header && { header }),
      momentY,
      numberY,
      axisY: grid.bottom,
      numberSize,
      captions,
      referenceAt,
    },
  };
}

/** Pixels from the top of the frame for a value. */
export const yOf = ({ base, top, min, max }: ChartLayout, v: number): number => base - ((v - min) / (max - min)) * (base - top);

/** The caption on screen at a moment, if there is one. Compared in frames, so a start never lands between two. */
export function captionAt(layout: ChartLayout, local: number, fps: number): ChartCaptionLayout | undefined {
  const f = Math.round(local * fps);
  return layout.captions.find((c) => f >= Math.round(c.start * fps) && f < Math.round(c.end * fps));
}

/** Seconds most people need for a line of text, plus a moment to find it. */
export const readingTime = (text: string): number => 0.6 + text.split(/\s+/).filter(Boolean).length * 0.28;

export const LINE = CHART.line;
export const DOT = CHART.dot;
