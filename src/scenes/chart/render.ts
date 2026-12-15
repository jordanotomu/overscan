import { chartStyle, typeStyle } from '../../design/frame.ts';
import { resolvePairing } from '../../design/palette.ts';
import { connected, indexBefore, valueAt, type Series } from '../../data/series.ts';
import { momentLabel, rangeLabel, ticksBetween } from '../../data/time.ts';
import type { ChartSceneSpec } from '../../scene/schema.ts';
import { textPath, typePaths } from '../../svg/type.ts';
import { esc, n } from '../../svg/util.ts';
import { advance, inkLeft } from '../../text/shape.ts';
import type { SceneRenderer } from '../types.ts';
import { viewAt, type View } from './camera.ts';
import { captionAt, DOT, formatValue, LINE, yOf, type ChartLayout } from './layout.ts';

export type Point = [x: number, y: number];

/** Time to pixels at one view. */
export const xOf = (view: View, width: number, t: number): number => view.head * width + ((t - view.time) / view.span) * width;

/**
 * The line up to the camera's front, in unbroken pieces. When there are many
 * more points than pixels, each pixel column keeps its lowest and highest.
 */
export function visibleRuns(series: Series, view: View, width: number, y: (v: number) => number): Point[][] {
  const { t, v } = series;
  const from = view.time - view.head * view.span;
  const first = Math.max(0, indexBefore(t, from));
  const last = indexBefore(t, view.time);
  const dense = last - first > width * 2;
  const runs: Point[][] = [];
  let run: Point[] = [];
  const close = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  let column = NaN;
  let low: Point | undefined;
  let high: Point | undefined;
  const flush = () => {
    if (low && high) run.push(...(low === high ? [low] : low[0] <= high[0] ? [low, high] : [high, low]));
    low = high = undefined;
  };
  for (let i = first; i <= last; i++) {
    const value = v[i];
    if (value === null || value === undefined) continue;
    const point: Point = [xOf(view, width, t[i] as number), y(value)];
    if (!dense) run.push(point);
    else {
      if (Math.floor(point[0]) !== column) flush();
      column = Math.floor(point[0]);
      if (!low || point[1] > low[1]) low = point;
      if (!high || point[1] < high[1]) high = point;
    }
    if (!connected(series, i)) {
      flush();
      close();
    }
  }
  flush();
  const now = valueAt(series, view.time);
  if (now !== null && run.length > 0) run.push([xOf(view, width, view.time), y(now)]);
  close();
  return runs;
}

const join = (points: readonly Point[]) => points.map(([x, y]) => `${n(x)},${n(y)}`).join(' L');

/** One line or filled area that grows to the right while the camera follows its front. */
export const renderChart: SceneRenderer<ChartSceneSpec, ChartLayout> = ({ spec, layout, width, height, fps, local }) => {
  const { field, color } = resolvePairing(spec);
  const { grid, series, camera, base, header } = layout;
  const { scale, left, right } = grid;
  const ink = spec.ink ?? color;
  const inside = spec.layout === 'inside';
  const onPlot = inside ? field : ink;
  const view = viewAt(camera, local);
  const value = valueAt(series, view.time);
  const front = view.head * width;
  const caption = captionAt(layout, local, fps);
  const closing = caption?.display === true;
  let plot = '';
  let words = '';

  const { reference } = spec;
  if (reference && Math.round(local * fps) >= Math.round(layout.referenceAt * fps)) {
    const y = yOf(layout, reference.value);
    plot += `<line x1="0" x2="${n(width)}" y1="${n(y)}" y2="${n(y)}" stroke="${esc(ink)}" stroke-width="${n(4 * scale)}" stroke-dasharray="${n(4 * scale)} ${n(14 * scale)}"/>`;
    if (reference.label) {
      const label = typeStyle('label', scale);
      words += textPath(reference.label, { x: left - inkLeft(reference.label, label.size, label.face), y: y - 36 * scale, size: label.size, face: label.face, fill: ink });
    }
  }

  for (const run of visibleRuns(series, view, width, (v) => yOf(layout, v))) {
    const [a, b] = [run[0] as Point, run[run.length - 1] as Point];
    plot +=
      spec.mark === 'area'
        ? `<path fill="${esc(color)}" d="M${n(a[0])},${n(base)} L${join(run)} L${n(b[0])},${n(base)}Z"/>`
        : `<path fill="none" stroke="${esc(color)}" stroke-width="${n(LINE * scale)}" stroke-linejoin="round" stroke-linecap="round" d="M${join(run)}"/>`;
  }
  if (!inside) plot += `<rect y="${n(base)}" width="${n(width)}" height="${n(Math.max(1, 3 * scale))}" fill="${esc(ink)}"/>`;
  // Once the front is at the edge the story is the whole shape, not where it ends.
  if (value !== null && front < right - DOT * scale) {
    plot += `<circle cx="${n(front)}" cy="${n(yOf(layout, value))}" r="${n(DOT * scale)}" fill="${esc(ink)}"/>`;
  }

  // The axis. A label shows only while all of it is inside the margins and, on an area, over the fill.
  const axis = typeStyle('label', scale);
  const from = view.time - view.head * view.span;
  const until = from + view.span;
  const gap = (view.span / width) * 150 * scale;
  for (const tick of ticksBetween(from, until, spec.timeZone, gap)) {
    const half = advance(tick.label, axis.size, axis.face) / 2;
    const x = xOf(view, width, tick.at);
    if (x - half < left || x + half > (inside ? Math.min(right, front - 24 * scale) : right)) continue;
    words += textPath(tick.label, { x, y: layout.axisY, size: axis.size, face: axis.face, fill: onPlot, align: 'middle' });
  }

  if (header) words += typePaths(header, left, grid.top, ink);
  const moment = chartStyle('moment', scale);
  const label = closing ? rangeLabel(Math.max(from, series.t[0] ?? from), view.time, spec.timeZone, series.step) : momentLabel(view.time, spec.timeZone, series.step);
  words += textPath(label, { x: left - inkLeft(label, moment.size, moment.face), y: layout.momentY, size: moment.size, face: moment.face, fill: ink, tabular: true });

  if (spec.readout && !closing) {
    const number = chartStyle('number', scale);
    const unit = chartStyle('unit', scale);
    if (value === null) {
      words += textPath('No data', { x: left, y: layout.numberY, size: unit.size, face: unit.face, fill: onPlot });
    } else {
      const text = formatValue(value, spec.decimals);
      const size = layout.numberSize;
      words += textPath(text, { x: left - 6 * scale, y: layout.numberY, size, face: number.face, fill: onPlot, tabular: true });
      if (spec.unit) {
        const x = left + advance(text, size, number.face, { tabular: true }) + 14 * scale;
        words += textPath(spec.unit, { x, y: layout.numberY, size: unit.size, face: unit.face, fill: onPlot });
      }
    }
  }
  if (caption) words += typePaths(caption.block, left, caption.y, onPlot);

  return { under: `<rect width="${n(width)}" height="${n(height)}" fill="${esc(field)}"/>${plot}`, over: words };
};
