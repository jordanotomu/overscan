import { describe, expect, it } from 'vitest';
import { cubicBezier, EASING_NAMES, getEasing, isEasing, lerp, progress } from '../src/timeline/easing.ts';

describe('easing', () => {
  it.each(EASING_NAMES)('%s maps 0 -> 0 and 1 -> 1', (name) => {
    const f = getEasing(name);
    expect(f(0)).toBeCloseTo(0, 10);
    expect(f(1)).toBeCloseTo(1, 10);
  });

  it('clamps inputs outside [0, 1]', () => {
    const f = getEasing('easeOutCubic');
    expect(f(-3)).toBe(0);
    expect(f(7)).toBe(1);
  });

  it.each(EASING_NAMES.filter((n) => n !== 'easeOutBack'))('%s is monotonic non-decreasing', (name) => {
    const f = getEasing(name);
    let prev = f(0);
    for (let i = 1; i <= 200; i++) {
      const v = f(i / 200);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
  });

  it('easeOutBack overshoots past 1 before settling', () => {
    const f = getEasing('easeOutBack');
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => f(i / 100)));
    expect(peak).toBeGreaterThan(1.05);
  });

  it('matches known values', () => {
    expect(getEasing('linear')(0.3)).toBeCloseTo(0.3);
    expect(getEasing('easeInQuad')(0.5)).toBeCloseTo(0.25);
    expect(getEasing('easeOutCubic')(0.5)).toBeCloseTo(0.875);
    expect(getEasing('easeInOutCubic')(0.5)).toBeCloseTo(0.5);
    expect(getEasing('easeInOutSine')(0.25)).toBeCloseTo((1 - Math.cos(Math.PI / 4)) / 2);
  });

  it('cubic-bezier(0,0,1,1) is linear and symmetric curves hit 0.5 at 0.5', () => {
    const lin = cubicBezier(0, 0, 1, 1);
    for (const t of [0.1, 0.33, 0.5, 0.9]) expect(lin(t)).toBeCloseTo(t, 6);
    expect(getEasing('cubic-bezier(0.42, 0, 0.58, 1)')(0.5)).toBeCloseTo(0.5, 6);
  });

  it('cubic-bezier solver agrees with a brute-force sampled curve', () => {
    // Oracle: sample the parametric curve densely and read y at the sample whose x is closest to t.
    const oracle = (x1: number, y1: number, x2: number, y2: number, t: number) => {
      const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
      let best = 0;
      let bestErr = Infinity;
      for (let i = 0; i <= 200_000; i++) {
        const s = i / 200_000;
        const err = Math.abs(bez(x1, x2, s) - t);
        if (err < bestErr) {
          bestErr = err;
          best = bez(y1, y2, s);
        }
      }
      return best;
    };
    const curves: [number, number, number, number][] = [
      [0.25, 0.1, 0.25, 1], // CSS "ease"
      [0.42, 0, 1, 1], // ease-in
      [0.34, 1.56, 0.64, 1], // overshooting "back" curve
      [0, 0, 0, 1], // flat derivative at the start (forces bisection fallback)
    ];
    for (const c of curves) {
      const f = cubicBezier(...c);
      for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) expect(f(t)).toBeCloseTo(oracle(...c, t), 4);
    }
  });

  it('validates easing specs', () => {
    expect(isEasing('easeOutExpo')).toBe(true);
    expect(isEasing('cubic-bezier(.17,.67,.83,.67)')).toBe(true);
    expect(isEasing('cubic-bezier(1.5, 0, 0, 1)')).toBe(false);
    expect(isEasing('wobble')).toBe(false);
    expect(isEasing('constructor')).toBe(false);
  });

  it('progress() maps a time window through an easing', () => {
    const lin = getEasing('linear');
    expect(progress(5, 4, 2, lin)).toBeCloseTo(0.5);
    expect(progress(3, 4, 2, lin)).toBe(0);
    expect(progress(9, 4, 2, lin)).toBe(1);
    expect(progress(4, 4, 0, lin)).toBe(1);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });
});
