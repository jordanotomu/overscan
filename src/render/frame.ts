import type { CompiledClip } from '../compile.ts';
import { renderCaption } from '../scenes/caption.ts';
import { renderChat } from '../scenes/chat/render.ts';
import { renderImage } from '../scenes/image.ts';
import type { SceneRenderer } from '../scenes/types.ts';
import type { SceneSpec, TransitionKind } from '../scene/schema.ts';
import { esc, group, n, scaleAround } from '../svg/util.ts';
import { frameTime, stateAt, type ActiveScene } from '../timeline/timeline.ts';

const RENDERERS: Record<SceneSpec['type'], SceneRenderer> = {
  chat: renderChat,
  caption: renderCaption,
  image: renderImage,
};

function renderActive(clip: CompiledClip, active: ActiveScene, defs: string[]): string {
  const scene = clip.scenes[active.entry.index];
  if (!scene) throw new Error(`no compiled scene at index ${active.entry.index}`);
  return RENDERERS[scene.spec.type]({ clip, scene, local: active.local, id: `s${active.entry.index}-`, defs });
}

/** Compose outgoing and incoming scene layers for a transition at progress p. */
function composeTransition(kind: TransitionKind, outgoing: string, incoming: string, p: number, clip: CompiledClip, defs: string[]): string {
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
      defs.push(`<clipPath id="wipe"><rect width="${n(W * p)}" height="${H}"/></clipPath>`);
      return outgoing + group(incoming, { clip: 'wipe' });
    }
  }
}

/**
 * Build the complete SVG document for one frame. Pure and deterministic:
 * the same clip and frame index always produce the same string, which is
 * what makes content-hash caching of rasterized frames safe.
 */
export function renderFrameSvg(clip: CompiledClip, frame: number): string {
  const t = frameTime(frame, clip.fps);
  const state = stateAt(clip.timeline, t);
  const defs: string[] = [];
  const incoming = renderActive(clip, state.incoming, defs);
  let body: string;
  if (state.outgoing && state.incoming.entry.transition) {
    const outgoing = renderActive(clip, state.outgoing, defs);
    body = composeTransition(state.incoming.entry.transition.type, outgoing, incoming, state.transitionProgress, clip, defs);
  } else {
    body = incoming;
  }
  const { width: W, height: H } = clip;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
    `<rect width="${W}" height="${H}" fill="${esc(clip.background)}"/>` +
    body +
    `</svg>`
  );
}
