import type {
  CaptionSceneSpec,
  ChartSceneSpec,
  ChatSceneSpec,
  Clip,
  ImageSceneSpec,
  ListSceneSpec,
  SceneSpec,
  TitleSceneSpec,
} from './scene/schema.ts';
import { SceneValidationError } from './scene/validate.ts';
import { layoutCaption, type CaptionLayout } from './scenes/caption.ts';
import { layoutChart, type ChartLayout } from './scenes/chart/layout.ts';
import { layoutBlocks, type BlocksLayout } from './scenes/chat/blocks.ts';
import { chatDuration, layoutChat } from './scenes/chat/layout.ts';
import type { PhoneLayout } from './scenes/chat/phone.ts';
import { layoutImage, type ImageLayout } from './scenes/image.ts';
import { layoutList, type ListLayout } from './scenes/list.ts';
import { layoutTitle, type TitleLayout } from './scenes/title.ts';
import { buildTimeline, totalFrames, type Timeline } from './timeline/timeline.ts';

export interface ImageAsset {
  /** What goes in the SVG's <image href>: a file path for resvg, a URL in a browser. */
  href: string;
  width: number;
  height: number;
}

interface Compiled<Spec extends SceneSpec, Layout> {
  type: Spec['type'];
  spec: Spec;
  /** Seconds, rounded to a whole number of frames. */
  duration: number;
  layout: Layout;
}

export type CompiledScene =
  | Compiled<ChartSceneSpec, ChartLayout>
  | Compiled<TitleSceneSpec, TitleLayout>
  | Compiled<ImageSceneSpec, ImageLayout>
  | Compiled<ChatSceneSpec, BlocksLayout | PhoneLayout>
  | Compiled<ListSceneSpec, ListLayout>
  | Compiled<CaptionSceneSpec, CaptionLayout>;

/**
 * Everything a worker needs to render any frame, with all I/O and layout done
 * up front. Plain data, so it can be structured-cloned to worker threads.
 */
export interface CompiledClip {
  width: number;
  height: number;
  fps: number;
  background: string;
  scenes: CompiledScene[];
  timeline: Timeline;
  totalFrames: number;
  /** Hash of every external asset's bytes; part of the frame cache key. */
  assetsDigest: string;
}

/** What layout needs from the outside world. Supplied by Node or by a browser. */
export interface LayoutHost {
  fps?: number;
  /** Size and address of an image the clip refers to. Throws AssetError if there is none. */
  image: (src: string) => ImageAsset;
  /** Text of a data file a chart refers to. Throws AssetError if there is none. */
  data?: (src: string) => string;
  assetsDigest?: string;
}

export class AssetError extends Error {
  override name = 'AssetError';
}

function layoutScene(spec: SceneSpec, index: number, width: number, height: number, host: LayoutHost): CompiledScene {
  switch (spec.type) {
    case 'chart': {
      if (!host.data) throw new AssetError(`no way to read "${spec.data}"`);
      const result = layoutChart(spec, host.data(spec.data), width, height);
      // A chart can only be checked against its data here, so it reports problems the way the validator does.
      if (!result.ok) throw new SceneValidationError(result.issues.map(({ path, message }) => ({ path: `scenes[${index}].${path}`, message })));
      return { type: 'chart', spec, duration: spec.duration, layout: result.layout };
    }
    case 'title':
      return { type: 'title', spec, duration: spec.duration, layout: layoutTitle(spec, width, height) };
    case 'image':
      return { type: 'image', spec, duration: spec.duration, layout: layoutImage(spec, host.image(spec.src), width, height) };
    case 'list':
      return { type: 'list', spec, duration: spec.duration, layout: layoutList(spec, width, height) };
    case 'caption':
      return { type: 'caption', spec, duration: spec.duration, layout: layoutCaption(spec, width, height) };
    case 'chat': {
      const layout: BlocksLayout | PhoneLayout =
        spec.skin === 'phone' ? { skin: 'phone', ...layoutChat(spec, width, height) } : layoutBlocks(spec, width, height);
      return { type: 'chat', spec, duration: chatDuration(spec, layout), layout };
    }
  }
}

/** Lay out every scene and build the timeline. Synchronous and free of I/O. */
export function layoutClip(clip: Clip, host: LayoutHost): CompiledClip {
  const fps = host.fps ?? clip.fps;
  // Cuts land on frames. Scene files store seconds, and 0.04 s at 24 fps
  // should mean one frame, not one frame and a rounding error that adds up.
  const snap = (seconds: number) => Math.max(1, Math.round(seconds * fps)) / fps;
  const scenes = clip.scenes.map((spec, i): CompiledScene => {
    const scene = layoutScene(spec, i, clip.width, clip.height, host);
    return { ...scene, duration: snap(scene.duration) };
  });
  const timeline = buildTimeline(
    scenes.map(({ duration, spec: { transition: t } }) => ({
      duration,
      transition: t && { ...t, duration: snap(t.duration) },
    })),
  );
  return {
    width: clip.width,
    height: clip.height,
    fps,
    background: clip.background,
    scenes,
    timeline,
    totalFrames: totalFrames(timeline, fps),
    assetsDigest: host.assetsDigest ?? '',
  };
}
