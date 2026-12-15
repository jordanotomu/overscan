import { describe, expect, it } from 'vitest';
import { buildTimeline, frameTime, stateAt, TimelineError, totalFrames } from '../src/timeline/timeline.ts';

const fade = (duration: number) => ({ type: 'fade' as const, duration, easing: 'linear' });

describe('timeline', () => {
  it('lays scenes end to end without transitions', () => {
    const tl = buildTimeline([{ duration: 2 }, { duration: 3 }, { duration: 1.5 }]);
    expect(tl.entries.map((e) => [e.start, e.end])).toEqual([[0, 2], [2, 5], [5, 6.5]]);
    expect(tl.duration).toBe(6.5);
    expect(totalFrames(tl, 30)).toBe(195);
  });

  it('overlaps scenes by the transition duration', () => {
    const tl = buildTimeline([{ duration: 2 }, { duration: 3, transition: fade(0.5) }, { duration: 2, transition: fade(1) }]);
    expect(tl.entries.map((e) => [e.start, e.end])).toEqual([[0, 2], [1.5, 4.5], [3.5, 5.5]]);
    expect(tl.duration).toBe(5.5);
  });

  it('ignores a transition on the first scene', () => {
    const tl = buildTimeline([{ duration: 2, transition: fade(1) }]);
    expect(tl.entries[0]?.start).toBe(0);
    expect(tl.entries[0]?.transition).toBeUndefined();
  });

  it('rejects transitions longer than the scenes they join', () => {
    expect(() => buildTimeline([{ duration: 1 }, { duration: 3, transition: fade(1.5) }])).toThrow(TimelineError);
    expect(() => buildTimeline([{ duration: 3 }, { duration: 1, transition: fade(1.5) }])).toThrow(TimelineError);
    // Previous scene's own incoming transition eats into the time it can donate.
    expect(() =>
      buildTimeline([{ duration: 2 }, { duration: 1.2, transition: fade(1) }, { duration: 2, transition: fade(0.5) }]),
    ).toThrow(/previous has 0.20s/);
  });

  it('reports which scenes are active at a time, with eased transition progress', () => {
    const tl = buildTimeline([{ duration: 2 }, { duration: 3, transition: fade(1) }]);
    const before = stateAt(tl, 0.5);
    expect(before.outgoing).toBeUndefined();
    expect(before.incoming.entry.index).toBe(0);
    expect(before.transitionProgress).toBe(1);

    const mid = stateAt(tl, 1.5);
    expect(mid.outgoing?.entry.index).toBe(0);
    expect(mid.outgoing?.local).toBeCloseTo(1.5);
    expect(mid.incoming.entry.index).toBe(1);
    expect(mid.incoming.local).toBeCloseTo(0.5);
    expect(mid.transitionProgress).toBeCloseTo(0.5);

    const after = stateAt(tl, 2.5);
    expect(after.outgoing).toBeUndefined();
    expect(after.incoming.local).toBeCloseTo(1.5);
  });

  it('clamps past the end to the last scene', () => {
    const tl = buildTimeline([{ duration: 1 }, { duration: 1 }]);
    expect(stateAt(tl, 99).incoming.entry.index).toBe(1);
  });

  it('samples frames at f / fps and rounds total frames', () => {
    expect(frameTime(45, 30)).toBe(1.5);
    expect(totalFrames(buildTimeline([{ duration: 2.01 }]), 30)).toBe(60);
    expect(totalFrames(buildTimeline([{ duration: 0.001 }]), 30)).toBe(1);
  });

  it('frame boundaries land in the right scene', () => {
    const tl = buildTimeline([{ duration: 1 }, { duration: 1 }]);
    // Frame 30 at 30fps is t = 1.0, the first frame of scene 2.
    expect(stateAt(tl, frameTime(29, 30)).incoming.entry.index).toBe(0);
    expect(stateAt(tl, frameTime(30, 30)).incoming.entry.index).toBe(1);
  });
});
