import type { Face } from '../text/fonts.ts';
import { outline, type ShapeOptions } from '../text/shape.ts';
import { measureText } from '../text/measure.ts';
import type { TypeBlock } from '../text/type.ts';
import { attrs, esc, n } from './util.ts';

export interface TextRun extends ShapeOptions {
  x: number;
  /** Baseline. */
  y: number;
  size: number;
  face: Face;
  fill: string;
  opacity?: number | undefined;
  /** Which end of the text sits at x. Default "start". */
  align?: 'start' | 'middle' | 'end';
}

/** One line of text as a filled outline. */
export function textPath(text: string, run: TextRun): string {
  const d = outline(text, run.size, run.face, run);
  if (!d) return '';
  const shift = run.align && run.align !== 'start' ? measureText(text, run.size, run.face, run) * (run.align === 'middle' ? 0.5 : 1) : 0;
  const { opacity } = run;
  return `<path transform="translate(${n(run.x - shift)} ${n(run.y)})" fill="${esc(run.fill)}"${attrs({ 'fill-opacity': opacity !== undefined && opacity < 1 ? opacity : undefined })} d="${d}"/>`;
}

export interface MaskEntrance {
  /** Frames since the type should start to appear; negative means not yet. */
  frame: number;
  /** Frames the move takes. */
  frames: number;
  ease: (t: number) => number;
  /** Prefix for clip ids. */
  id: string;
  defs: string[];
}

/** Draw a block of type with its top-left corner at (x, y), optionally part-way through a mask entrance. */
export function typePaths(block: TypeBlock, x: number, y: number, fill: string, entrance?: MaskEntrance): string {
  let out = '';
  const { size, face, tracking } = block;
  block.lines.forEach((line, i) => {
    // Each line starts one frame after the one above it.
    const p = entrance ? (entrance.frame - i + 1) / entrance.frames : 1;
    if (p <= 0) return;
    const baseline = y + line.baseline;
    const draw = (dy: number) => textPath(line.text, { x: x + line.x, y: baseline + dy, size, face, tracking, fill });
    if (p >= 1 || !entrance) {
      out += draw(0);
      return;
    }
    // Tall enough for accented capitals above and descenders below.
    const reach = size * 1.14;
    const id = `${entrance.id}m${i}`;
    entrance.defs.push(
      `<clipPath id="${id}"><rect${attrs({ x: x - size, y: baseline - size * 0.92, width: block.width + size * 2, height: reach })}/></clipPath>`,
    );
    out += `<g clip-path="url(#${id})">${draw(reach * (1 - entrance.ease(p)))}</g>`;
  });
  return out;
}
