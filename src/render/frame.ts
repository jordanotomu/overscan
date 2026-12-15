import type { CompiledClip } from '../layout.ts';
import { renderCaption } from '../scenes/caption.ts';
import { renderChart } from '../scenes/chart/render.ts';
import { renderBlocks } from '../scenes/chat/blocks.ts';
import { renderPhone } from '../scenes/chat/phone.ts';
import { renderImage } from '../scenes/image.ts';
import { renderList } from '../scenes/list.ts';
import { renderTitle } from '../scenes/title.ts';
import type { Picture, SceneDrawing } from '../scenes/types.ts';
import type { TransitionKind } from '../scene/schema.ts';
import { attrs, esc, group, n, scaleAround } from '../svg/util.ts';
import { frameTime, stateAt, type ActiveScene } from '../timeline/timeline.ts';

function drawScene(clip: CompiledClip, active: ActiveScene, idPrefix: string, defs: string[]): SceneDrawing {
  const scene = clip.scenes[active.entry.index];
  if (!scene) throw new Error(`no compiled scene at index ${active.entry.index}`);
  const base = {
    width: clip.width,
    height: clip.height,
    fps: clip.fps,
    duration: scene.duration,
    local: active.local,
    id: `${idPrefix}s${active.entry.index}-`,
    defs,
  };
  switch (scene.type) {
    case 'chart':
      return renderChart({ ...base, spec: scene.spec, layout: scene.layout });
    case 'title':
      return renderTitle({ ...base, spec: scene.spec, layout: scene.layout });
    case 'image':
      return renderImage({ ...base, spec: scene.spec, layout: scene.layout });
    case 'list':
      return renderList({ ...base, spec: scene.spec, layout: scene.layout });
    case 'caption':
      return renderCaption({ ...base, spec: scene.spec, layout: scene.layout });
    case 'chat':
      return scene.layout.skin === 'phone'
        ? renderPhone({ ...base, spec: scene.spec, layout: scene.layout })
        : renderBlocks({ ...base, spec: scene.spec, layout: scene.layout });
  }
}

function pictureMarkup({ image, placed, window: w }: Picture, clip: CompiledClip, id: string, defs: string[]): string {
  const img = `<image${attrs({ href: image.href, x: placed.x, y: placed.y, width: placed.width, height: placed.height, preserveAspectRatio: 'none' })}/>`;
  if (w.x === 0 && w.y === 0 && w.width === clip.width && w.height === clip.height) return img;
  defs.push(`<clipPath id="${id}"><rect${attrs({ x: w.x, y: w.y, width: w.width, height: w.height })}/></clipPath>`);
  return group(img, { clip: id });
}

const flatten = (d: SceneDrawing, clip: CompiledClip, id: string, defs: string[]): string =>
  d.under + (d.picture ? pictureMarkup(d.picture, clip, id, defs) : '') + d.over;

function svgDocument(clip: CompiledClip, defs: string[], body: string): string {
  const { width: W, height: H } = clip;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
    body +
    `</svg>`
  );
}

/** Compose outgoing and incoming scene layers for a transition at progress p. */
function composeTransition(kind: TransitionKind, outgoing: string, incoming: string, p: number, clip: CompiledClip, id: string, defs: string[]): string {
  const { width: W, height: H } = clip;
  switch (kind) {
    case 'fade':
      return outgoing + group(incoming, { opacity: p });
    case 'slide-left':
      return (
        group(outgoing, { transform: `translate(${n(-W * p)} 0)` }) +
        group(incoming, { transform: `translate(${n(W * (1 - p))} 0)` })
      );
    case 'slide-up':
      return (
        group(outgoing, { transform: `translate(0 ${n(-H * p)})` }) +
        group(incoming, { transform: `translate(0 ${n(H * (1 - p))})` })
      );
    case 'zoom':
      return (
        group(outgoing, { transform: scaleAround(1 + 0.25 * p, W / 2, H / 2) }) +
        group(incoming, { opacity: p, transform: scaleAround(0.85 + 0.15 * p, W / 2, H / 2) })
      );
    case 'wipe': {
      defs.push(`<clipPath id="${id}"><rect width="${n(W * p)}" height="${H}"/></clipPath>`);
      return outgoing + group(incoming, { clip: id });
    }
  }
}

export interface FrameOptions {
  /** Prefix for every id in the document, for pages that hold several frames at once. */
  idPrefix?: string;
}

/**
 * Build the complete SVG document for one frame. Pure and deterministic:
 * the same clip and frame index always produce the same string, which is
 * what makes content-hash caching of rasterized frames safe.
 */
export function renderFrameSvg(clip: CompiledClip, frame: number, { idPrefix = '' }: FrameOptions = {}): string {
  const state = stateAt(clip.timeline, frameTime(frame, clip.fps));
  const defs: string[] = [];
  const scene = (active: ActiveScene) =>
    flatten(drawScene(clip, active, idPrefix, defs), clip, `${idPrefix}s${active.entry.index}-picture`, defs);
  let body = scene(state.incoming);
  if (state.outgoing && state.incoming.entry.transition) {
    body = composeTransition(
      state.incoming.entry.transition.type,
      scene(state.outgoing),
      body,
      state.transitionProgress,
      clip,
      `${idPrefix}wipe`,
      defs,
    );
  }
  return svgDocument(clip, defs, `<rect width="${clip.width}" height="${clip.height}" fill="${esc(clip.background)}"/>` + body);
}

export interface FrameLayers {
  /** SVG below the photo. */
  under: string;
  picture: Picture;
  /** SVG above the photo, on a transparent ground. Empty when there is nothing to draw. */
  over: string;
}

/**
 * A frame with a photo, split so the photo can be resampled from decoded
 * pixels (see render/picture.ts). Undefined when the frame has no photo, or
 * while a transition is moving it; renderFrameSvg covers those.
 */
export function frameLayers(clip: CompiledClip, frame: number): FrameLayers | undefined {
  const state = stateAt(clip.timeline, frameTime(frame, clip.fps));
  if (state.outgoing) return undefined;
  const defs: string[] = [];
  const { under, picture, over } = drawScene(clip, state.incoming, '', defs);
  if (!picture) return undefined;
  return { under: svgDocument(clip, [], under), picture, over: over && svgDocument(clip, defs, over) };
}
