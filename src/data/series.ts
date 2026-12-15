import { parseTime } from './time.ts';

/** One line of numbers over time, in time order. */
export interface Series {
  /** Milliseconds since 1970. */
  t: number[];
  /** null where the file has no value. */
  v: (number | null)[];
  /** The usual time between two values. */
  step: number;
}

export class DataError extends Error {
  override name = 'DataError';
  /** The setting to point at: the file itself, or one of its columns. */
  readonly field: 'data' | 'x' | 'y';
  constructor(message: string, field: 'data' | 'x' | 'y' = 'data') {
    super(message);
    this.field = field;
  }
}

type Cell = string | number | null | undefined;
interface Table {
  columns: string[];
  rows: Cell[][];
  /** What to call row i in a message. */
  where: (i: number) => string;
}

/** Comma-separated values with a header. Quotes work as usual; lines starting with # are notes. */
function parseCsv(text: string): Table {
  const rows: string[][] = [];
  const lines: number[] = [];
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (line.trim() === '' || line.startsWith('#')) return;
      const cells: string[] = [];
      for (const [, quoted, plain] of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) cells.push((quoted?.replace(/""/g, '"') ?? plain ?? '').trim());
      rows.push(cells);
      lines.push(i + 1);
    });
  const [columns = [], ...body] = rows;
  return { columns, rows: body, where: (i) => `line ${lines[i + 1] ?? 0}` };
}

/** A list of [time, value] pairs, or a list of objects. */
function parseJson(text: string): Table {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new DataError(`not valid JSON (${(err as Error).message})`);
  }
  if (!Array.isArray(json)) throw new DataError('the JSON has to be a list of [time, value] pairs or of objects');
  const where = (i: number) => `item ${i + 1}`;
  const list = json as unknown[];
  if (Array.isArray(list[0])) return { columns: ['time', 'value'], rows: list as Cell[][], where };
  const columns = Object.keys((list[0] as object | undefined) ?? {});
  return { columns, rows: list.map((row) => columns.map((c) => (row as Record<string, Cell>)[c])), where };
}

/** Column names of a data file, or none if it can't be read. */
export function columnsOf(text: string): string[] {
  try {
    return (/^\s*[[{]/.test(text) ? parseJson(text) : parseCsv(text)).columns;
  } catch {
    return [];
  }
}

const MISSING = new Set(['', 'na', 'n/a', 'nan', 'null', '-']);

/** Read a data file into a series. Throws DataError naming the line that is wrong. */
export function parseSeries(text: string, opts: { zone: string; x?: string | undefined; y?: string | undefined }): Series {
  const table = /^\s*[[{]/.test(text) ? parseJson(text) : parseCsv(text);
  const { columns, rows, where } = table;
  const column = (name: string | undefined, fallback: number, field: 'x' | 'y') => {
    if (name === undefined) return fallback;
    const i = columns.indexOf(name);
    if (i < 0) throw new DataError(`no column called "${name}"; the file has ${columns.join(', ') || 'none'}`, field);
    return i;
  };
  const x = column(opts.x, 0, 'x');
  const y = column(opts.y, 1, 'y');
  if (rows.length < 2) throw new DataError('needs a header and at least two rows');

  const t: number[] = [];
  const v: (number | null)[] = [];
  rows.forEach((row, i) => {
    const prev = t[i - 1] ?? -Infinity;
    const cell = row[x];
    let time: number;
    if (typeof cell === 'number' && !(Number.isInteger(cell) && cell >= 1000 && cell < 3000)) {
      time = Math.abs(cell) > 1e11 ? cell : cell * 1000; // milliseconds or seconds since 1970
    } else {
      try {
        time = parseTime(String(cell ?? ''), opts.zone, prev);
      } catch (err) {
        throw new DataError(`${where(i)}: ${(err as Error).message}`, 'x');
      }
    }
    if (time <= prev) throw new DataError(`${where(i)}: ${String(cell)} doesn’t come after the row before it`, 'x');
    const raw = row[y];
    const missing = raw === null || raw === undefined || (typeof raw === 'string' && MISSING.has(raw.toLowerCase()));
    const value = missing ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) throw new DataError(`${where(i)}: "${String(raw)}" is not a number`, 'y');
    t.push(time);
    v.push(value);
  });
  const steps = t.slice(1).map((time, i) => time - (t[i] ?? 0));
  return { t, v, step: steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 1 };
}

/** Index of the last time at or before `at`, or -1. */
export function indexBefore(times: readonly number[], at: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] as number) <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** True if a line may be drawn from point i to the next: both have values, and no rows are missing between them. */
export function connected({ t, v, step }: Series, i: number): boolean {
  const [a, b] = [v[i], v[i + 1]];
  return a !== null && a !== undefined && b !== null && b !== undefined && (t[i + 1] as number) - (t[i] as number) <= step * 3;
}

/** The value on the line at any instant, straight between points. Null in a gap or outside the data. */
export function valueAt(series: Series, at: number): number | null {
  const { t, v } = series;
  const i = indexBefore(t, at);
  if (i < 0) return null;
  if (t[i] === at) return v[i] ?? null;
  if (!connected(series, i)) return null;
  const [t0, t1, a, b] = [t[i] as number, t[i + 1] as number, v[i] as number, v[i + 1] as number];
  return a + ((b - a) * (at - t0)) / (t1 - t0);
}
