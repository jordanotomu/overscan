export interface ScrollEvent {
  time: number;
  offset: number;
}

/** Scroll offset at time t, easing between successive scroll targets. */
export function scrollAt(events: readonly ScrollEvent[], t: number, ease: (p: number) => number, duration: number): number {
  const at = (from: number, to: number, start: number, now: number) =>
    duration > 0 ? from + (to - from) * ease(Math.min(1, (now - start) / duration)) : to;
  // Each event retargets the animation from wherever the previous one had got to,
  // so overlapping events stay continuous.
  let base = 0;
  let target = 0;
  let start = 0;
  for (const ev of events) {
    if (ev.time > t) break;
    base = at(base, target, start, ev.time);
    target = ev.offset;
    start = ev.time;
  }
  return at(base, target, start, t);
}
