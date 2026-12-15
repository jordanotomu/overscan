import { useSyncExternalStore } from 'react';

/**
 * The playhead. It moves up to 60 times a second, so it lives outside the main
 * store: only the preview, the playhead and the timecode listen to it.
 */
export interface ClockState {
  frame: number;
  /** Frames advanced per frame of real time: 1 plays, -1 plays backwards, 0 is stopped. */
  rate: number;
  loop: boolean;
}

let state: ClockState = { frame: 0, rate: 0, loop: false };
let total = 1;
let fps = 30;
const listeners = new Set<() => void>();
let request = 0;
let origin = { time: 0, frame: 0 };

function set(patch: Partial<ClockState>): void {
  const next = { ...state, ...patch };
  if (next.frame === state.frame && next.rate === state.rate && next.loop === state.loop) return;
  state = next;
  for (const listener of listeners) listener();
}

const clamp = (frame: number) => Math.max(0, Math.min(total - 1, Math.round(frame)));

function tick(now: number): void {
  request = 0;
  if (state.rate === 0) return;
  // Position comes from elapsed time, so slow paints drop frames instead of slowing down.
  let frame = origin.frame + Math.trunc(((now - origin.time) / 1000) * fps * state.rate);
  if (frame >= total || frame < 0) {
    if (!state.loop) {
      set({ frame: clamp(frame), rate: 0 });
      return;
    }
    frame = state.rate > 0 ? 0 : total - 1;
    origin = { time: now, frame };
  }
  set({ frame });
  request = requestAnimationFrame(tick);
}

export const clock = {
  get: (): ClockState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Tell the clock how long the clip is. Keeps the playhead inside it. */
  configure(next: { total: number; fps: number }): void {
    total = Math.max(1, next.total);
    fps = next.fps;
    set({ frame: clamp(state.frame) });
  },
  seek(frame: number): void {
    set({ frame: clamp(frame) });
    origin = { time: performance.now(), frame: state.frame };
  },
  play(rate = 1): void {
    let { frame } = state;
    if (rate > 0 && frame >= total - 1) frame = 0;
    if (rate < 0 && frame === 0) frame = total - 1;
    origin = { time: performance.now(), frame };
    set({ frame, rate });
    if (!request && rate !== 0) request = requestAnimationFrame(tick);
  },
  stop: (): void => set({ rate: 0 }),
  toggle: (): void => (state.rate === 0 ? clock.play(1) : clock.stop()),
  setLoop: (loop: boolean): void => set({ loop }),
};

export const useClock = <T,>(select: (s: ClockState) => T): T => useSyncExternalStore(clock.subscribe, () => select(state));

/** Minutes, seconds and frames. */
export function timecode(frame: number, rate: number): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  const seconds = Math.floor(frame / rate);
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}:${pad(frame % rate)}`;
}
