import type { ImageSceneSpec } from '../scene/schema.ts';
import { attrs, esc, n } from '../svg/util.ts';
import { layoutTextBlock, type TextBlock } from '../text/block.ts';
import { FONT_FAMILY } from '../text/fonts.ts';
import { clamp01, getEasing, lerp } from '../timeline/easing.ts';
import type { SceneContext } from './types.ts';

export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
): Viewport {
  const cover = Math.max(frame.width / img.width, frame.height / img.height);
  const width = img.width * cover * zoom;
  const height = img.height * cover * zoom;
  const x = Math.min(0, Math.max(frame.width - width, frame.width / 2 - fx * width));
  const y = Math.min(0, Math.max(frame.height - height, frame.height / 2 - fy * height));
  return { x, y, width, height };
}

export function layoutImageCaption(spec: ImageSceneSpec, width: number): TextBlock | undefined {
  if (!spec.caption) return undefined;
  const s = width / 1080;
  return layoutTextBlock(spec.caption.text, {
    maxWidth: width * 0.8,
    weight: 800,
    size: spec.caption.size * s,
    lineHeight: 1.15,
    align: 'center',
  });
}

export function renderImage(ctx: SceneContext): string {
  const { scene, local, clip } = ctx;
  const spec = scene.spec as ImageSceneSpec;
  const img = scene.image;
  if (!img) throw new Error('image scene was not compiled');
  const { width: W, height: H } = clip;
  const s = W / 1080;

  // Ken Burns runs across the whole scene; the scene easing shapes the motion.
  const p = getEasing(spec.easing)(clamp01(local / scene.duration));
  const { from, to } = spec.kenBurns;
  const vp = kenBurnsViewport(img, clip, lerp(from.scale, to.scale, p), lerp(from.x, to.x, p), lerp(from.y, to.y, p));

  let out = `<image${attrs({ href: img.path, x: vp.x, y: vp.y, width: vp.width, height: vp.height, preserveAspectRatio: 'none' })}/>`;
  if (spec.dim > 0) out += `<rect width="${W}" height="${H}" fill="#000" opacity="${n(spec.dim)}"/>`;

  const block = scene.imageCaption;
  if (spec.caption && block) {
    const padX = 40 * s;
    const padY = 26 * s;
    const boxW = block.width + padX * 2;
    const boxH = block.height + padY * 2;
    const boxX = (W - boxW) / 2;
    const boxY =
      spec.caption.position === 'top' ? 260 * s : spec.caption.position === 'center' ? (H - boxH) / 2 : H - boxH - 320 * s;
    const textX = (W - W * 0.8) / 2;
    const cp = getEasing('easeOutBack')(clamp01((local - 0.2) / 0.4));
    let text = '';
    for (const w of block.words) {
      text += `<text${attrs({
        x: textX + w.x,
        y: boxY + padY + w.baseline,
        'font-family': FONT_FAMILY,
        'font-size': block.size,
        'font-weight': block.weight,
        fill: spec.caption.color,
      })}>${esc(w.text)}</text>`;
    }
    const cy = boxY + boxH / 2;
    out +=
      `<g opacity="${n(clamp01(cp))}" transform="translate(${n(W / 2)} ${n(cy)}) scale(${n(0.85 + 0.15 * cp)}) translate(${n(-W / 2)} ${n(-cy)})">` +
      `<rect${attrs({ x: boxX, y: boxY, width: boxW, height: boxH, rx: 28 * s, fill: '#000000', opacity: 0.55 })}/>${text}</g>`;
  }
  return out;
}
