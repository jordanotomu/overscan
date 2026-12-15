/** Where the camera is at one moment. */
export interface View {
  /** The data time at the front of the line. */
  time: number;
  /** Milliseconds of data across the full width of the frame. */
  span: number;
  /** Where the front of the line stands, as a share of the frame's width. */
  head: number;
}

export interface CameraKey extends View {
  /** Seconds into the scene. */
  at: number;
}

/** Keys with the slope of each curve worked out, as plain data that can go to a worker. */
export interface Camera {
  at: number[];
  curves: Record<keyof View, { y: number[]; m: number[] }>;
}

/**
 * Slopes for a smooth curve through the keys that never overshoots one
 * (Fritsch and Butland's monotone cubic). The line must never run backwards
 * or past the moment a key asks for, which an ordinary spline would do.
 */
function slopes(x: readonly number[], y: readonly number[]): number[] {
  const n = x.length;
  const h = (i: number) => (x[i + 1] as number) - (x[i] as number);
  const d = (i: number) => ((y[i + 1] as number) - (y[i] as number)) / h(i);
  return x.map((_, i) => {
    if (n < 2) return 0;
    if (i === 0) return d(0);
    if (i === n - 1) return d(n - 2);
    const [before, after] = [d(i - 1), d(i)];
    if (before * after <= 0) return 0;
    const w1 = 2 * h(i) + h(i - 1);
    const w2 = h(i) + 2 * h(i - 1);
    return (w1 + w2) / (w1 / before + w2 / after);
  });
}

/** Holds before the first key and after the last, so the camera eases to a stop instead of hitting it. */
export function prepareCamera(keys: readonly CameraKey[], duration: number): Camera {
  const all = [...keys];
  const [first, last] = [all[0], all[all.length - 1]];
  if (first && first.at > 0) all.unshift({ ...first, at: 0 });
  if (last && last.at < duration) all.push({ ...last, at: duration });
  const at = all.map((k) => k.at);
  const curve = (pick: (k: CameraKey) => number) => {
    const y = all.map(pick);
    return { y, m: slopes(at, y) };
  };
  // Zooming multiplies the span, so it is even in logarithms.
  return { at, curves: { time: curve((k) => k.time), span: curve((k) => Math.log(k.span)), head: curve((k) => k.head) } };
}

export function viewAt({ at, curves }: Camera, s: number): View {
  const n = at.length;
  let i = 0;
  while (i < n - 2 && s >= (at[i + 1] as number)) i++;
  const [x0 = 0, x1 = x0] = [at[i], at[i + 1]];
  const h = x1 - x0;
  const p = h > 0 ? Math.max(0, Math.min(1, (s - x0) / h)) : 0;
  const read = ({ y, m }: { y: number[]; m: number[] }) => {
    const [y0 = 0, y1 = y0, m0 = 0, m1 = 0] = [y[i], y[i + 1], m[i], m[i + 1]];
    if (p === 0) return y0;
    if (p === 1 || (y0 === y1 && m0 === 0 && m1 === 0)) return y1;
    const q = 1 - p;
    return y0 * (1 + 2 * p) * q * q + m0 * h * p * q * q + y1 * p * p * (3 - 2 * p) - m1 * h * p * p * q;
  };
  return { time: read(curves.time), span: Math.exp(read(curves.span)), head: read(curves.head) };
}

/** Seconds into the scene at which the line first reaches `time`; undefined if it never does. */
export function arrivalAt(camera: Camera, time: number): number | undefined {
  const end = camera.at[camera.at.length - 1] ?? 0;
  const reached = (s: number) => viewAt(camera, s).time >= time - 1;
  if (!reached(end)) return undefined;
  if (reached(0)) return 0;
  let lo = 0;
  let hi = end;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (reached(mid)) hi = mid;
    else lo = mid;
  }
  // A key's own moment should come out as that key's second, not a hair before it.
  return camera.at.find((at) => Math.abs(at - hi) < 0.02 && reached(at)) ?? hi;
}
