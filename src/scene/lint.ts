import { contrast, resolvePairing } from '../design/palette.ts';
import type { CompiledClip, CompiledScene } from '../layout.ts';
import { blockColors } from '../scenes/chat/blocks.ts';
import { phonePalette } from '../scenes/chat/phone.ts';
import { rowDelay } from '../scenes/list.ts';
import type { Face } from '../text/fonts.ts';
import { missingGlyphs } from '../text/shape.ts';
import type { ValidationIssue } from './validate.ts';

/** WCAG AA for normal text. Video type is large, but it is also read in a second or two. */
export const MIN_CONTRAST = 4.5;

type Report = (path: string, message: string) => void;

function checkText(report: Report, path: string, text: string | undefined, face: Face): void {
  if (!text) return;
  const missing = missingGlyphs(text, face);
  if (missing.length === 0) return;
  const list = missing.slice(0, 5).join(' ') + (missing.length > 5 ? ' …' : '');
  report(path, `the fonts have no glyph for ${list}, so it will be left out`);
}

function checkContrast(report: Report, path: string, field: string, color: string, what = 'type'): void {
  const ratio = contrast(field, color);
  if (ratio !== undefined && ratio < MIN_CONTRAST) {
    report(path, `${what} ${color} on ${field} has a contrast of ${ratio.toFixed(1)}:1, below ${MIN_CONTRAST}:1`);
  }
}

function checkScene(scene: CompiledScene, report: Report): void {
  const tooLong = 'does not fit the frame even at the smallest size';
  switch (scene.type) {
    case 'title': {
      const { spec, layout } = scene;
      checkText(report, 'text', spec.text, 'display');
      checkText(report, 'note', spec.note, 600);
      const { field, color } = resolvePairing(spec);
      checkContrast(report, 'color', field, color);
      if (!layout.main.fits) report('text', tooLong);
      if (layout.note && !layout.note.fits) report('note', tooLong);
      return;
    }
    case 'list': {
      const { spec, layout } = scene;
      checkText(report, 'title', spec.title, 'display');
      const { field, color } = resolvePairing(spec);
      checkContrast(report, 'color', field, color);
      if (!layout.fits) report('rows', 'do not fit under the title even at the smallest size');
      if (layout.title && !layout.title.fits) report('title', tooLong);
      spec.rows.forEach((row, i) => {
        checkText(report, `rows[${i}].label`, row.label, 600);
        checkText(report, `rows[${i}].value`, row.value, 600);
        if (rowDelay(spec, i) >= scene.duration) report(`rows[${i}]`, 'appears after the scene has ended');
      });
      return;
    }
    case 'image': {
      const { spec, layout } = scene;
      const { caption } = spec;
      if (!caption) return;
      checkText(report, 'caption.text', caption.text, layout.caption?.face ?? 600);
      if (spec.window !== 'full') {
        const pair = resolvePairing(spec);
        checkContrast(report, caption.color ? 'caption.color' : 'color', pair.field, caption.color ?? pair.color);
      }
      if (layout.caption && !layout.caption.fits) report('caption.text', tooLong);
      if (caption.delay >= scene.duration) report('caption.delay', 'the caption appears after the scene has ended');
      return;
    }
    case 'caption': {
      const { spec } = scene;
      for (const key of ['text', 'kicker', 'subtitle'] as const) checkText(report, key, spec[key], key === 'text' ? spec.weight : 600);
      if (typeof spec.background === 'string') checkContrast(report, 'color', spec.background, spec.color);
      return;
    }
    case 'chat': {
      const { spec, layout } = scene;
      if (layout.skin === 'phone') {
        const pal = phonePalette(spec);
        checkContrast(report, 'colors.outgoingText', pal.outgoing, pal.outgoingText, 'outgoing type');
        checkContrast(report, 'colors.incomingText', pal.incoming, pal.incomingText, 'incoming type');
        checkText(report, 'contact.name', spec.contact.name, 600);
        checkText(report, 'contact.status', spec.contact.status, 'label');
      } else {
        const colors = blockColors(spec);
        checkContrast(report, spec.colors?.outgoing ? 'colors.outgoing' : 'color', colors.me.field, colors.me.color);
        if (spec.colors?.incoming) checkContrast(report, 'colors.incoming', colors.them.field, colors.them.color);
        checkText(report, 'contact.name', spec.contact.name, 'label');
        checkText(report, 'me', spec.me, 'label');
      }
      const face: Face = layout.skin === 'phone' ? 400 : 600;
      layout.items.forEach((item, i) => {
        const at = `messages[${i}]`;
        const message = spec.messages[i];
        if (!message) return;
        if ('timestamp' in message) checkText(report, `${at}.timestamp`, message.timestamp, 'label');
        else {
          checkText(report, `${at}.text`, message.text, face);
          checkText(report, `${at}.receipt`, message.receipt, 'label');
          checkText(report, `${at}.name`, message.name, 'label');
        }
        if (item.appearAt >= scene.duration) report(at, 'lands after the scene has ended');
      });
    }
  }
}

/**
 * Things that are valid but probably not what the author wants: characters
 * the fonts can't draw, low contrast, type that doesn't fit, and messages
 * that never appear. Paths match validation errors.
 */
export function lintClip(clip: CompiledClip): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  clip.scenes.forEach((scene, i) => {
    checkScene(scene, (path, message) => issues.push({ path: `scenes[${i}].${path}`, message }));
  });
  return issues;
}
