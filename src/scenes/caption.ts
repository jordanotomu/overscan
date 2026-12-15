import type { CaptionSceneSpec } from '../scene/schema.ts';
import { attrs, esc, group, linearGradient, n, scaleAround } from '../svg/util.ts';
import { layoutTextBlock, type TextBlock } from '../text/block.ts';
import { FONT_FAMILY } from '../text/fonts.ts';
import { getEasing } from '../timeline/easing.ts';
import type { SceneContext } from './types.ts';

export interface CaptionLayout {
  main: TextBlock;
  kicker?: TextBlock;
  subtitle?: TextBlock;
  /** Left edge of the text column. */
  x: number;
  /** Top of each block in frame px. */
  kickerY: number;
  mainY: number;
  subtitleY: number;
}

export function layoutCaption(spec: CaptionSceneSpec, width: number, height: number): CaptionLayout {
  const s = width / 1080;
  const colWidth = width * 0.84;
  const x = (width - colWidth) / 2;
  const align = spec.align;
  const main = layoutTextBlock(spec.text, {
    maxWidth: colWidth,
    weight: spec.weight,
    size: spec.size !== undefined ? spec.size * s : undefined,
    maxSize: 150 * s,
    minSize: 40 * s,
    maxHeight: height * 0.5,
    maxLines: 6,
    lineHeight: 1.1,
    align,
    highlight: spec.highlight,
  });
  const kicker = spec.kicker
    ? layoutTextBlock(spec.kicker.toUpperCase(), { maxWidth: colWidth, weight: 700, size: 34 * s, align })
    : undefined;
  const subtitle = spec.subtitle
    ? layoutTextBlock(spec.subtitle, { maxWidth: colWidth, weight: 400, size: Math.max(34 * s, main.size * 0.36), lineHeight: 1.3, align })
    : undefined;

  const gap = 36 * s;
  const total =
    (kicker ? kicker.height + gap : 0) + main.height + (subtitle ? gap + subtitle.height : 0);
  const top = (height - total) / 2;
  const kickerY = top;
  const mainY = top + (kicker ? kicker.height + gap : 0);
  const subtitleY = mainY + main.height + gap;
  return {
    main,
    x,
    kickerY,
    mainY,
    subtitleY,
    ...(kicker && { kicker }),
    ...(subtitle && { subtitle }),
  };
}

function textWords(
  block: TextBlock,
  x: number,
  y: number,
  color: string,
  accent: string,
  wordStyle?: (index: number, cx: number, cy: number) => { transform?: string; opacity?: number },
): string {
  let out = '';
  block.words.forEach((w, i) => {
    const el = `<text${attrs({
      x: x + w.x,
      y: y + w.baseline,
      'font-family': FONT_FAMILY,
      'font-size': block.size,
      'font-weight': block.weight,
      fill: w.highlight ? accent : color,
    })}>${esc(w.text)}</text>`;
    if (!wordStyle) {
      out += el;
      return;
    }
    const cy = y + w.baseline - block.size * 0.35;
    out += group(el, wordStyle(i, x + w.x, cy));
  });
  return out;
}

export function renderCaption(ctx: SceneContext): string {
  const { scene, local, clip, defs, id } = ctx;
  const spec = scene.spec as CaptionSceneSpec;
  const layout = scene.caption;
  if (!layout) throw new Error('caption scene was not compiled');
  const { width: W, height: H } = clip;
  const s = W / 1080;
  const ease = getEasing(spec.easing);

  let bg: string;
  if (typeof spec.background === 'string') {
    bg = `<rect width="${W}" height="${H}" fill="${esc(spec.background)}"/>`;
  } else {
    const gid = `${id}bg`;
    defs.push(linearGradient(gid, spec.background.from, spec.background.to, spec.background.angle));
    bg = `<rect width="${W}" height="${H}" fill="url(#${gid})"/>`;
  }

  const enter = 0.5;
  const p = ease(local / enter);
  let mainSvg: string;
  if (spec.animation === 'words') {
    const count = layout.main.words.length;
    const stagger = Math.min(0.14, (scene.duration * 0.5) / Math.max(1, count));
    mainSvg = textWords(layout.main, layout.x, layout.mainY, spec.color, spec.accent, (i, cx, cy) => {
      const wp = ease((local - i * stagger) / 0.25);
      return { opacity: Math.min(1, wp * 1.5), transform: scaleAround(0.6 + 0.4 * wp, cx, cy) };
    });
  } else {
    mainSvg = textWords(layout.main, layout.x, layout.mainY, spec.color, spec.accent);
    const cx = W / 2;
    const cy = layout.mainY + layout.main.height / 2;
    if (spec.animation === 'fade') mainSvg = group(mainSvg, { opacity: p });
    else if (spec.animation === 'rise') mainSvg = group(mainSvg, { opacity: p, transform: `translate(0 ${n(80 * s * (1 - p))})` });
    else mainSvg = group(mainSvg, { opacity: Math.min(1, p * 1.6), transform: scaleAround(0.7 + 0.3 * p, cx, cy) });
  }

  const late = ease((local - 0.25) / enter);
  const kicker = layout.kicker
    ? group(textWords(layout.kicker, layout.x, layout.kickerY, spec.accent, spec.accent), { opacity: p })
    : '';
  const subtitle = layout.subtitle
    ? group(textWords(layout.subtitle, layout.x, layout.subtitleY, spec.color, spec.accent), {
        opacity: late * 0.85,
        transform: `translate(0 ${n(30 * s * (1 - late))})`,
      })
    : '';
  return bg + kicker + mainSvg + subtitle;
}
