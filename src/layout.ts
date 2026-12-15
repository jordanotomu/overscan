import type { Clip, SceneSpec } from './scene/schema.ts';
import { layoutCaption, type CaptionLayout } from './scenes/caption.ts';
import { chatDuration, layoutChat, type ChatLayout } from './scenes/chat/layout.ts';
import { layoutImageCaption } from './scenes/image.ts';
import type { TextBlock } from './text/block.ts';
import { buildTimeline, totalFrames, type Timeline } from './timeline/timeline.ts';

export interface ImageAsset {
  /** What goes in the SVG's <image href>: a file path for resvg, a URL in a browser. */
  href: string;
  width: number;
  height: number;
}

export interface CompiledScene {
  spec: SceneSpec;
  duration: number;
  chat?: ChatLayout;
  caption?: CaptionLayout;
  image?: ImageAsset;
  imageCaption?: TextBlock;
}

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
  assetsDigest?: string;
}

export class AssetError extends Error {
  override name = 'AssetError';
}

/** Lay out every scene and build the timeline. Synchronous and free of I/O. */
export function layoutClip(clip: Clip, host: LayoutHost): CompiledClip {
  const fps = host.fps ?? clip.fps;
  const scenes = clip.scenes.map((spec): CompiledScene => {
    switch (spec.type) {
      case 'chat': {
        const chat = layoutChat(spec, clip.width, clip.height);
        return { spec, duration: chatDuration(spec, chat), chat };
      }
      case 'image': {
        const imageCaption = layoutImageCaption(spec, clip.width);
        return { spec, duration: spec.duration, image: host.image(spec.src), ...(imageCaption && { imageCaption }) };
      }
      case 'caption':
        return { spec, duration: spec.duration, caption: layoutCaption(spec, clip.width, clip.height) };
    }
  });

  const timeline = buildTimeline(scenes.map((s) => ({ duration: s.duration, transition: s.spec.transition })));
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
