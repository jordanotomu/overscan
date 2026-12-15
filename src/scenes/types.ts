import type { ImageAsset } from '../layout.ts';

/** A rectangle in frame pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Per-frame context handed to scene renderers. */
export interface SceneContext<Spec, Layout> {
  spec: Spec;
  layout: Layout;
  /** Frame size in px. */
  width: number;
  height: number;
  fps: number;
  /** Scene length in seconds. */
  duration: number;
  /** Seconds since this scene started. */
  local: number;
  /** Unique prefix for ids in <defs>, so two scenes in a transition never collide. */
  id: string;
  /** Push gradient/clip definitions here; they are emitted once in the frame's <defs>. */
  defs: string[];
}

/** A photo: where the whole image lies, and the part of the frame it may show through. */
export interface Picture {
  image: ImageAsset;
  placed: Rect;
  window: Rect;
}

/**
 * What a scene draws, back to front. Photos are kept apart from the markup so
 * the renderer can resample them from pixels it has already decoded.
 */
export interface SceneDrawing {
  under: string;
  picture?: Picture;
  over: string;
}

export type SceneRenderer<Spec, Layout> = (ctx: SceneContext<Spec, Layout>) => SceneDrawing;
