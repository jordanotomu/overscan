import { frameGrid, typeStyle, type FrameGrid } from '../design/frame.ts';
import { resolvePairing } from '../design/palette.ts';
import type { ListSceneSpec } from '../scene/schema.ts';
import { textPath, typePaths } from '../svg/type.ts';
import { esc, n } from '../svg/util.ts';
import { measureText } from '../text/measure.ts';
import { setType, type TypeBlock } from '../text/type.ts';
import { arrival } from './enter.ts';
import type { SceneRenderer } from './types.ts';

export interface ListRowLayout {
  label: TypeBlock;
  value?: string;
  /** Top edge of the row's rule. */
  y: number;
  /** Top of the label's capitals. */
  textY: number;
}

export interface ListLayout {
  grid: FrameGrid;
  title?: TypeBlock;
  rows: ListRowLayout[];
  size: number;
  /** False when the rows don't fit under the title even at the smallest size. */
  fits: boolean;
}

/** Title at the top margin, rows standing on the bottom margin. Every row shares one type size. */
export function layoutList(spec: ListSceneSpec, width: number, height: number): ListLayout {
  const grid = frameGrid(width, height);
  const { scale, measure, top, bottom, rule } = grid;
  const title = spec.title
    ? setType(spec.title, typeStyle('heading', scale, spec.size), { maxWidth: measure, maxHeight: (bottom - top) * 0.45, balance: true })
    : undefined;
  const style = typeStyle('row', scale);
  const room = bottom - top - (title ? title.height + style.size : 0);

  const at = (size: number) => {
    const gap = size * 0.6;
    const pad = size * 0.4;
    const labels = spec.rows.map((row) => {
      const valueWidth = row.value ? measureText(row.value, size, style.face, { tabular: true }) + gap : 0;
      return setType(row.label, { ...style, size, minSize: size }, { maxWidth: measure - valueWidth, balance: true });
    });
    const heights = labels.map((label) => rule + pad * 2 + label.height);
    // The last row's text stands on the margin, so its bottom padding hangs below.
    const total = heights.reduce((a, b) => a + b, 0) - pad;
    const oneLine = labels.every((label) => label.fits && label.lines.length === 1);
    return { size, pad, labels, heights, total, oneLine };
  };

  let chosen = at(style.size);
  for (let size = style.size; size >= style.minSize; size -= 2 * scale) {
    chosen = at(size);
    // Prefer shrinking to a fifth smaller over breaking a label onto two lines.
    if (chosen.total <= room && (chosen.oneLine || size < style.size * 0.8)) break;
  }

  let y = bottom - chosen.total;
  const rows = chosen.labels.map((label, i): ListRowLayout => {
    const row: ListRowLayout = { label, y, textY: y + rule + chosen.pad };
    const value = spec.rows[i]?.value;
    if (value) row.value = value;
    y += chosen.heights[i] ?? 0;
    return row;
  });
  const fits = chosen.total <= room && chosen.labels.every((l) => l.fits);
  return { grid, ...(title && { title }), rows, size: chosen.size, fits };
}

/** Seconds into the scene at which row i shows up. */
export const rowDelay = (spec: ListSceneSpec, i: number): number => (spec.reveal === 'rows' ? spec.interval * (i + 1) : 0);

export const renderList: SceneRenderer<ListSceneSpec, ListLayout> = (ctx) => {
  const { spec, layout, width, height } = ctx;
  const { field, color } = resolvePairing(spec);
  const { grid, title, rows, size } = layout;
  let over = title ? typePaths(title, grid.left, grid.top, color, arrival(ctx, spec.enter, 0).mask) : '';
  rows.forEach((row, i) => {
    const { visible, mask } = arrival(ctx, spec.enter, rowDelay(spec, i), `r${i}`);
    if (!visible) return;
    over += `<rect x="${n(grid.left)}" y="${n(row.y)}" width="${n(grid.measure)}" height="${n(grid.rule)}" fill="${esc(color)}"/>`;
    over += typePaths(row.label, grid.left, row.textY, color, mask);
    if (row.value) {
      const baseline = row.textY + (row.label.lines[0]?.baseline ?? 0);
      over += textPath(row.value, { x: grid.right, y: baseline, size, face: row.label.face, fill: color, align: 'end', tabular: true });
    }
  });
  return { under: `<rect width="${width}" height="${height}" fill="${esc(field)}"/>`, over };
};
