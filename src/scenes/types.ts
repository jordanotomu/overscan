import type { CompiledClip, CompiledScene } from '../compile.ts';

/** Per-frame context handed to scene renderers. */
export interface SceneContext {
  clip: CompiledClip;
  scene: CompiledScene;
  /** Seconds since this scene started. */
  local: number;
  /** Unique prefix for ids in <defs>, so two scenes in a transition never collide. */
  id: string;
  /** Push gradient/clip definitions here; they are emitted once in the frame's <defs>. */
  defs: string[];
}

export type SceneRenderer = (ctx: SceneContext) => string;
