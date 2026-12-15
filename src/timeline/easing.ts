/**
 * Easing functions map normalized progress t in [0, 1] to eased progress.
 * All named easings satisfy f(0) = 0 and f(1) = 1. Inputs outside [0, 1]
 * are clamped, so callers can pass raw (localTime / duration) values.
 */
export type EasingFn = (t: number) => number;

export const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t);

const BACK_C1 = 1.70158;
const BACK_C3 = BACK_C1 + 1;

const named = {
  linear: (t: number) => t,
  easeInQuad: (t: number) => t * t,
  easeOutQuad: (t: number) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  easeInCubic: (t: number) => t * t * t,
  easeOutCubic: (t: number) => 1 - (1 - t) ** 3,
  easeInOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  easeOutQuart: (t: number) => 1 - (1 - t) ** 4,
  easeOutExpo: (t: number) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  easeInOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  easeOutBack: (t: number) => 1 + BACK_C3 * (t - 1) ** 3 + BACK_C1 * (t - 1) ** 2,
} satisfies Record<string, EasingFn>;

export type EasingName = keyof typeof named;
export const EASING_NAMES = Object.keys(named) as EasingName[];

const BEZIER_RE =
  /^cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)$/;

/**
 * CSS-style cubic-bezier(x1, y1, x2, y2). Solves x(s) = t for the curve
 * parameter s with Newton-Raphson, falling back to bisection when the
 * derivative is too flat, then returns y(s).
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn {
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new RangeError('cubic-bezier x values must be within [0, 1]');
  }
  // Polynomial coefficients for B(s) = ((a*s + b)*s + c)*s
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;

  const solveS = (x: number): number => {
    let s = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(s) - x;
      if (Math.abs(err) < 1e-7) return s;
      const d = slopeX(s);
      if (Math.abs(d) < 1e-6) break;
      s -= err / d;
    }
    let lo = 0;
    let hi = 1;
    s = x;
    for (let i = 0; i < 60; i++) {
      const v = sampleX(s);
      if (Math.abs(v - x) < 1e-7) break;
      if (v < x) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return s;
  };

  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return sampleY(solveS(t));
  };
}

const cache = new Map<string, EasingFn>();

/** Resolve an easing spec (a name or "cubic-bezier(...)") to a function. */
export function getEasing(spec: string): EasingFn {
  const hit = cache.get(spec);
  if (hit) return hit;
  let fn: EasingFn;
  if (Object.hasOwn(named, spec)) {
    const base = named[spec as EasingName];
    fn = (t) => base(clamp01(t));
  } else {
    const m = BEZIER_RE.exec(spec);
    if (!m) throw new RangeError(`Unknown easing "${spec}"`);
    const [x1, y1, x2, y2] = m.slice(1).map(Number) as [number, number, number, number];
    fn = cubicBezier(x1, y1, x2, y2);
  }
  cache.set(spec, fn);
  return fn;
}

export function isEasing(spec: string): boolean {
  try {
    getEasing(spec);
    return true;
  } catch {
    return false;
  }
}

/** Eased progress of `t` through the window [start, start + duration]. */
export function progress(t: number, start: number, duration: number, easing: EasingFn): number {
  if (duration <= 0) return t >= start ? 1 : 0;
  return easing(clamp01((t - start) / duration));
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
