import { MASK_FRAMES } from '../design/frame.ts';
import type { MaskEntrance } from '../svg/type.ts';
import { getEasing } from '../timeline/easing.ts';

export interface Arrival {
  /** False until the type's delay has passed. */
  visible: boolean;
  mask?: MaskEntrance;
}

/** Work out whether type that enters `delay` seconds into a scene is hidden, moving or in place. */
export function arrival(
  ctx: { local: number; fps: number; id: string; defs: string[]; spec: { easing: string } },
  enter: 'cut' | 'mask',
  delay: number,
  key = '',
): Arrival {
  // Compare whole frames: seconds in a scene file rarely fall exactly on one.
  const frame = Math.round(ctx.local * ctx.fps) - Math.round(delay * ctx.fps);
  if (frame < 0) return { visible: false };
  if (enter === 'cut') return { visible: true };
  // The move is five frames at 30 fps and lasts as long at other rates.
  const frames = Math.max(2, Math.round((MASK_FRAMES / 30) * ctx.fps));
  return { visible: true, mask: { frame, frames, ease: getEasing(ctx.spec.easing), id: `${ctx.id}${key}`, defs: ctx.defs } };
}
