import { frameGrid, typeStyle, type FrameGrid } from '../design/frame.ts';
import { resolvePairing, WHITE } from '../design/palette.ts';
import type { ImageAsset } from '../layout.ts';
import type { ImageSceneSpec } from '../scene/schema.ts';
import { typePaths } from '../svg/type.ts';
import { esc, n } from '../svg/util.ts';
import { setType, type TypeBlock } from '../text/type.ts';
import { clamp01, getEasing, lerp } from '../timeline/easing.ts';
import { arrival } from './enter.ts';
import type { Rect, SceneRenderer } from './types.ts';

/**
 * Where to draw an image so it covers the frame at `zoom` (1 = cover fit)
 * with the focal point (fx, fy) as close to the frame center as possible
 * without exposing the frame edges.
 */
export function kenBurnsViewport(
  img: { width: number; height: number },
  frame: { width: number; height: number },
  zoom: number,
  fx: number,
  fy: number,
): Rect {
  const cover = Math.max(frame.width / img.width, frame.height / img.height);
  const width = img.width * cover * zoom;
  const height = img.height * cover * zoom;
  const x = Math.min(0, Math.max(frame.width - width, frame.width / 2 - fx * width));
  const y = Math.min(0, Math.max(frame.height - height, frame.height / 2 - fy * height));
  return { x, y, width, height };
}

export interface ImageLayout {
  grid: FrameGrid;
  image: ImageAsset;
  window: Rect;
  caption?: TypeBlock;
  captionY: number;
}

export function layoutImage(spec: ImageSceneSpec, image: ImageAsset, width: number, height: number): ImageLayout {
  const grid = frameGrid(width, height);
  const { scale, measure } = grid;
  const full = spec.window === 'full';
  const bandHeight = spec.window === 'full' ? height : Math.round(height * spec.window.size);
  const pictureAtTop = spec.window !== 'full' && spec.window.edge === 'top';
  const window: Rect = { x: 0, y: full || pictureAtTop ? 0 : height - bandHeight, width, height: bandHeight };

  // Type goes in the part of the safe area the picture leaves free, one side margin away from its edge.
  const top = pictureAtTop ? bandHeight + grid.left : grid.top;
  const bottom = full || pictureAtTop ? grid.bottom : window.y - grid.left;

  const { caption: text } = spec;
  if (!text) return { grid, image, window, captionY: 0 };
  const style = typeStyle((text.style ?? (full ? 'text' : 'display')) === 'display' ? 'display' : 'text', scale, text.size);
  const caption = setType(text.text, style, { maxWidth: measure, maxHeight: Math.max(0, bottom - top), balance: true });
  const position = text.position ?? (full || pictureAtTop ? 'bottom' : 'top');
  const captionY =
    position === 'top' ? top : position === 'bottom' ? bottom - caption.height : (top + bottom - caption.height) / 2;
  return { grid, image, window, caption, captionY };
}

export const renderImage: SceneRenderer<ImageSceneSpec, ImageLayout> = (ctx) => {
  const { spec, layout, width, height, local, duration } = ctx;
  const { field, color } = resolvePairing(spec);
  const { grid, image, window, caption } = layout;

  // The move runs across the whole scene; the scene easing shapes it.
  const p = getEasing(spec.easing)(clamp01(local / duration));
  const { from, to } = spec.kenBurns;
  const vp = kenBurnsViewport(image, window, lerp(from.scale, to.scale, p), lerp(from.x, to.x, p), lerp(from.y, to.y, p));
  const placed = { ...vp, x: window.x + vp.x, y: window.y + vp.y };

  let over = '';
  if (spec.dim > 0) {
    over += `<rect y="${n(window.y)}" width="${n(window.width)}" height="${n(window.height)}" fill="#000" fill-opacity="${n(spec.dim)}"/>`;
  }
  if (spec.caption && caption) {
    const { visible, mask } = arrival(ctx, spec.caption.enter, spec.caption.delay);
    const fill = spec.caption.color ?? (spec.window === 'full' ? WHITE : color);
    if (visible) over += typePaths(caption, grid.left, layout.captionY, fill, mask);
  }
  return { under: `<rect width="${width}" height="${height}" fill="${esc(field)}"/>`, picture: { image, placed, window }, over };
};
