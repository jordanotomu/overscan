/**
 * Run `fn` over `items` with at most `window` tasks outstanding, yielding
 * results strictly in input order even when tasks finish out of order.
 *
 * "Outstanding" counts tasks that are running *or* finished but not yet
 * yielded, so a slow consumer (e.g. ffmpeg applying backpressure) bounds
 * memory to `window` results instead of letting fast workers race ahead.
 */
export async function* orderedMap<T, R>(
  items: readonly T[],
  window: number,
  fn: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): AsyncGenerator<R, void, undefined> {
  if (window < 1) throw new RangeError('window must be >= 1');
  const pending = new Map<number, Promise<R>>();
  let next = 0;

  const fill = () => {
    while (next < items.length && pending.size < window) {
      const i = next++;
      const p = fn(items[i] as T, i);
      // Rejections are observed when the result is awaited in order; this
      // keeps a failure that lands early from becoming an unhandled rejection.
      p.catch(() => undefined);
      pending.set(i, p);
    }
  };

  try {
    for (let i = 0; i < items.length; i++) {
      signal?.throwIfAborted();
      fill();
      const result = await (pending.get(i) as Promise<R>);
      pending.delete(i);
      yield result;
    }
  } finally {
    pending.clear();
  }
}

/** Split [0, total) into contiguous [start, end) ranges of at most `size`. */
export function chunkRange(total: number, size: number): { start: number; end: number }[] {
  if (size < 1) throw new RangeError('chunk size must be >= 1');
  const out: { start: number; end: number }[] = [];
  for (let start = 0; start < total; start += size) out.push({ start, end: Math.min(total, start + size) });
  return out;
}
