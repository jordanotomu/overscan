import type { CaptionSceneSpec } from '../scene/schema.ts';
import { textPath } from '../svg/type.ts';
import { attrs, esc, group, linearGradient, n, scaleAround } from '../svg/util.ts';
import { layoutTextBlock, type TextBlock } from '../text/block.ts';
import { getEasing } from '../timeline/easing.ts';
import type { SceneRenderer } from './types.ts';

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
  const colWidth = width * 0.9;
  const x = (width - colWidth) / 2;
  const align = spec.align;
  const main = layoutTextBlock(spec.text, {
    maxWidth: colWidth,
    weight: spec.weight,
    size: spec.size !== undefined ? spec.size * s : undefined,
    maxSize: 190 * s,
    minSize: 40 * s,
    maxHeight: height * 0.5,
    maxLines: 6,
    lineHeight: 0.98,
    align,
    highlight: spec.highlight,
  });
  const small = { maxWidth: colWidth, size: 60 * s, lineHeight: 1.15, align };
  const kicker = spec.kicker ? layoutTextBlock(spec.kicker, { ...small, weight: 600 }) : undefined;
  const subtitle = spec.subtitle ? layoutTextBlock(spec.subtitle, { ...small, weight: 600 }) : undefined;

  const gap = 40 * s;
  const total = (kicker ? kicker.height + gap : 0) + main.height + (subtitle ? gap + subtitle.height : 0);
  const kickerY = (height - total) / 2;
  const mainY = kickerY + (kicker ? kicker.height + gap : 0);
  const subtitleY = mainY + main.height + gap;
  return { main, x, kickerY, mainY, subtitleY, ...(kicker && { kicker }), ...(subtitle && { subtitle }) };
}

/** One path per word, so single words can be colored or held back. */
function drawWords(block: TextBlock, x: number, y: number, color: string, accent: string, count = Infinity): string {
  return block.words
    .slice(0, count)
    .map((w) => textPath(w.text, { x: x + w.x, y: y + w.baseline, size: block.size, face: block.weight, fill: w.highlight ? accent : color }))
    .join('');
}

export const renderCaption: SceneRenderer<CaptionSceneSpec, CaptionLayout> = (ctx) => {
  const { spec, layout, local, defs, id, width: W, height: H } = ctx;
  const { main, x } = layout;

  let fill: string;
  if (typeof spec.background === 'string') {
    fill = esc(spec.background);
  } else {
    defs.push(linearGradient(`${id}bg`, spec.background.from, spec.background.to, spec.background.angle));
    fill = `url(#${id}bg)`;
  }

  const p = getEasing(spec.easing)(local / (spec.animation === 'fade' ? 0.5 : 0.2));
  let text: string;
  switch (spec.animation) {
    case 'words': {
      // Words land one at a time, spread over at most half the scene.
      const stagger = Math.min(0.14, (ctx.duration * 0.5) / Math.max(1, main.words.length));
      text = drawWords(main, x, layout.mainY, spec.color, spec.accent, Math.floor(local / stagger + 1e-6) + 1);
      break;
    }
    case 'fade':
      text = group(drawWords(main, x, layout.mainY, spec.color, spec.accent), { opacity: p });
      break;
    case 'pop':
      text = group(drawWords(main, x, layout.mainY, spec.color, spec.accent), {
        transform: scaleAround(0.9 + 0.1 * p, W / 2, layout.mainY + main.height / 2),
      });
      break;
    case 'rise': {
      text = drawWords(main, x, layout.mainY, spec.color, spec.accent);
      if (p < 1) {
        const reach = main.height + main.size * 0.2;
        defs.push(`<clipPath id="${id}rise"><rect${attrs({ y: layout.mainY - main.size * 0.1, width: W, height: reach })}/></clipPath>`);
        text = group(group(text, { transform: `translate(0 ${n(reach * (1 - p))})` }), { clip: `${id}rise` });
      }
      break;
    }
  }
  const kicker = layout.kicker ? drawWords(layout.kicker, x, layout.kickerY, spec.color, spec.accent) : '';
  const subtitle = layout.subtitle ? drawWords(layout.subtitle, x, layout.subtitleY, spec.color, spec.accent) : '';
  return { under: `<rect width="${W}" height="${H}" fill="${fill}"/>`, over: kicker + text + subtitle };
};
