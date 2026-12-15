import type { TransitionSpec } from '../scene/schema.ts';
import { getEasing } from './easing.ts';

export interface TimelineInput {
  duration: number;
  transition?: TransitionSpec | undefined;
}

export interface TimelineEntry {
  index: number;
  /** Absolute start time in seconds. */
  start: number;
  /** Absolute end time in seconds (exclusive). */
  end: number;
  duration: number;
  transition?: TransitionSpec | undefined;
}

export interface Timeline {
  entries: TimelineEntry[];
  duration: number;
}

export class TimelineError extends Error {
  override name = 'TimelineError';
  /** The scene whose transition is too long, if that is the problem. */
  readonly scene: number | undefined;
  constructor(message: string, scene?: number) {
    super(message);
    this.scene = scene;
  }
}

/**
 * Place scenes on a single time axis. A scene with a transition starts
 * `transition.duration` seconds before the previous scene ends, so the two
 * overlap for the length of the transition.
 */
export function buildTimeline(scenes: readonly TimelineInput[]): Timeline {
  const entries: TimelineEntry[] = [];
  let cursor = 0;
  scenes.forEach((scene, index) => {
    const prev = entries[index - 1];
    let start = cursor;
    let transition = scene.transition;
    if (!prev) {
      // Nothing to transition from on the first scene.
      transition = undefined;
    } else if (transition) {
      const d = transition.duration;
      const prevVisibleAlone = prev.duration - (prev.transition?.duration ?? 0);
      if (d > prevVisibleAlone + 1e-9 || d > scene.duration + 1e-9) {
        throw new TimelineError(
          `scenes[${index}]: transition (${d}s) is longer than the scene it overlaps ` +
            `(previous has ${prevVisibleAlone.toFixed(2)}s on its own, this one lasts ${scene.duration}s)`,
          index,
        );
      }
      start = prev.end - d;
    }
    const end = start + scene.duration;
    entries.push({ index, start, end, duration: scene.duration, transition });
    cursor = end;
  });
  return { entries, duration: cursor };
}

export function totalFrames(timeline: Timeline, fps: number): number {
  return Math.max(1, Math.round(timeline.duration * fps));
}

/** Time (s) at which frame `f` is sampled. */
export const frameTime = (frame: number, fps: number): number => frame / fps;

export interface ActiveScene {
  entry: TimelineEntry;
  /** Seconds since the scene started. */
  local: number;
}

export interface FrameState {
  /** The scene being transitioned away from, if any. */
  outgoing?: ActiveScene;
  incoming: ActiveScene;
  /** Eased transition progress in [0, 1]; 1 when no transition is running. */
  transitionProgress: number;
}

/**
 * Which scene(s) are on screen at time t. At most two scenes are ever
 * visible: the current one and, during its transition, the previous one.
 */
export function stateAt(timeline: Timeline, t: number): FrameState {
  const { entries } = timeline;
  const last = entries[entries.length - 1];
  if (!last) throw new TimelineError('timeline is empty');
  // Latest scene that has started; clamp to the final scene past the end.
  let idx = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    if ((entries[i] as TimelineEntry).start <= t + 1e-9) {
      idx = i;
      break;
    }
  }
  const entry = entries[idx] as TimelineEntry;
  const incoming: ActiveScene = { entry, local: Math.max(0, t - entry.start) };
  const prev = entries[idx - 1];
  const tr = entry.transition;
  if (prev && tr && t < entry.start + tr.duration) {
    const p = getEasing(tr.easing)((t - entry.start) / tr.duration);
    return { outgoing: { entry: prev, local: t - prev.start }, incoming, transitionProgress: p };
  }
  return { incoming, transitionProgress: 1 };
}
