import type { TypeStyle } from '../text/type.ts';
import tokens from './tokens.json' with { type: 'json' };

const T = tokens.frame;

export interface FrameGrid {
  width: number;
  height: number;
  /** Tokens are drawn for a 1080-wide frame; multiply by this. */
  scale: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Width between the side margins. */
  measure: number;
  rule: number;
}

/** Margins of a frame: 54px at the sides, 240px at the top and bottom, at 1080x1920. */
export function frameGrid(width: number, height: number): FrameGrid {
  const scale = width / 1080;
  const left = T.margin.side * scale;
  // Apps draw their own controls over the top and bottom of a vertical video,
  // so this margin follows the frame's height, not its width.
  const top = (T.margin.block / 1920) * height;
  return {
    width,
    height,
    scale,
    left,
    right: width - left,
    top,
    bottom: height - top,
    measure: width - left * 2,
    rule: Math.max(1, T.rule * scale),
  };
}

export type ChartRole = 'number' | 'unit' | 'moment' | 'caption' | 'closing';

export type TypeRole = 'display' | 'heading' | 'text' | 'message' | 'row' | 'label';

/** A type style from the tokens, scaled to the frame, optionally at another size. */
export function typeStyle(role: TypeRole, scale: number, size?: number): TypeStyle {
  const t = T[role] as TypeStyle;
  return { ...t, size: (size ?? t.size) * scale, minSize: Math.min(t.minSize, size ?? t.size) * scale };
}

/** The same for the type on a chart. */
export function chartStyle(role: ChartRole, scale: number): TypeStyle {
  const t = T.chart[role] as TypeStyle;
  return { ...t, size: t.size * scale, minSize: t.minSize * scale };
}

export const MASK_FRAMES = T.maskFrames;

export const CHART = T.chart;
