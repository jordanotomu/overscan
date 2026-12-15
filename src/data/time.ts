/**
 * Calendar math in a named time zone. Everything else in the engine works in
 * milliseconds since 1970, where every hour is as long as the next. Only
 * reading times from a file and writing labels need to know about clocks.
 */
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClock(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(zone, f);
  }
  return f;
}

export function isTimeZone(zone: string): boolean {
  try {
    wallClock(zone);
    return true;
  } catch {
    return false;
  }
}

/** What a clock on the wall reads, as if it were UTC. Makes calendar arithmetic plain arithmetic. */
export function toWall(t: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const { type, value } of wallClock(zone).formatToParts(t)) p[type] = Number(value);
  const ms = ((t % 1000) + 1000) % 1000;
  return Date.UTC(p['year'] ?? 0, (p['month'] ?? 1) - 1, p['day'], p['hour'], p['minute'], p['second']) + ms;
}

/**
 * The instants at which a wall clock shows `wall`: normally one, two in the
 * hour that repeats in autumn, none in the hour that is skipped in spring.
 */
export function fromWall(wall: number, zone: string): number[] {
  const offsets = new Set([wall - DAY, wall + DAY].map((t) => toWall(t, zone) - t));
  return [...offsets]
    .map((offset) => wall - offset)
    .filter((t) => toWall(t, zone) === wall)
    .sort((a, b) => a - b);
}

/** The first instant at or after a wall-clock time, for placing ticks: a skipped 2 am becomes 3 am. */
const wallToInstant = (wall: number, zone: string): number => fromWall(wall, zone)[0] ?? fromWall(wall + HOUR, zone)[0] ?? wall;

const TIME = /^(\d{4})(?:-(\d\d)(?:-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?)?)?)?$/;

/**
 * Read "2021", "2021-02", "2021-02-14" or "2021-02-14T19:30", with an optional
 * offset ("Z", "-06:00"). Without an offset the time is local to `zone`. When
 * a local time happens twice, the second one is meant if the first wouldn't
 * come after `after`.
 */
export function parseTime(text: string, zone: string, after = -Infinity): number {
  const m = TIME.exec(text.trim());
  if (!m) throw new Error(`"${text}" is not a time like 2021-02-14T19:30`);
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', offset] = m;
  const wall = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  const back = new Date(wall);
  if (back.getUTCMonth() !== Number(mo) - 1 || back.getUTCDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) {
    throw new Error(`"${text}" is not on the calendar`);
  }
  if (offset) {
    if (offset === 'Z') return wall;
    const minutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2));
    return wall - (offset.startsWith('-') ? -1 : 1) * minutes * 60_000;
  }
  const at = fromWall(wall, zone);
  const [first, second] = at;
  if (first === undefined) throw new Error(`"${text}" doesn’t exist in ${zone}: clocks skipped that hour`);
  return second !== undefined && first <= after ? second : first;
}

/** Write an instant the way parseTime reads it, with the zone's offset, so it can't be ambiguous. */
export function formatTime(t: number, zone: string): string {
  const wall = toWall(t, zone);
  const offset = Math.round((wall - t) / 60_000);
  const pad = (v: number) => String(v).padStart(2, '0');
  const iso = new Date(wall).toISOString();
  const abs = Math.abs(offset);
  return `${iso.slice(0, wall % 60_000 === 0 ? 16 : 19)}${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// ---------------------------------------------------------------- labels

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekday = (wall: number) => WEEKDAYS[new Date(wall).getUTCDay()] ?? '';
const month = (wall: number) => MONTHS[new Date(wall).getUTCMonth()] ?? '';
const date = (wall: number) => new Date(wall).getUTCDate();
const year = (wall: number) => new Date(wall).getUTCFullYear();

/** "7 pm", "1:30 pm", "noon". Midnight is "12 am", because "Monday, midnight" could be either end of Monday. */
export function clockLabel(wall: number): string {
  const at = new Date(wall);
  const [h, m] = [at.getUTCHours(), at.getUTCMinutes()];
  if (m === 0 && h === 12) return 'noon';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** Which hour, day, month or year `t` falls in, for data with one value per `step`. */
export function momentLabel(t: number, zone: string, step: number): string {
  const wall = toWall(t, zone);
  if (step < DAY * 0.9) return `${weekday(wall)}, ${clockLabel(Math.floor(wall / step) * step)}`;
  if (step < DAY * 27) return `${month(wall)} ${date(wall)}, ${year(wall)}`;
  if (step < DAY * 360) return `${month(wall)} ${year(wall)}`;
  return String(year(wall));
}

/** "February 13 to 19, 2021". The end is exclusive, so midnight belongs to the day before. */
export function rangeLabel(from: number, to: number, zone: string, step: number): string {
  const [a, b] = [toWall(from, zone), toWall(to - 1, zone)];
  if (step >= DAY * 360 || year(b) - year(a) > 1) return year(a) === year(b) ? String(year(a)) : `${year(a)} to ${year(b)}`;
  const sameYear = year(a) === year(b);
  const sameMonth = sameYear && month(a) === month(b);
  if (step >= DAY * 27) return sameMonth ? `${month(a)} ${year(a)}` : `${month(a)}${sameYear ? '' : ` ${year(a)}`} to ${month(b)} ${year(b)}`;
  if (sameMonth && date(a) === date(b)) return `${month(a)} ${date(a)}, ${year(a)}`;
  return `${month(a)} ${date(a)}${sameYear ? '' : `, ${year(a)}`} to ${sameMonth ? '' : `${month(b)} `}${date(b)}, ${year(b)}`;
}

// ---------------------------------------------------------------- ticks

export interface Tick {
  /** Where the hour, day, month or year begins. */
  start: number;
  /** Where its label is centered: on the start for hours, in the middle of anything longer. */
  at: number;
  label: string;
}

type Step = { unit: 'minute' | 'day' | 'month' | 'year'; by: number; ms: number };
const minutes = (by: number): Step => ({ unit: 'minute', by, ms: by * 60_000 });
const months = (by: number): Step => ({ unit: 'month', by, ms: by * 30 * DAY });
const years = (by: number): Step => ({ unit: 'year', by, ms: by * 365 * DAY });
const STEPS: Step[] = [
  ...[15, 30, 60, 180, 360, 720].map(minutes),
  { unit: 'day', by: 1, ms: DAY },
  ...[1, 3, 6].map(months),
  ...[1, 2, 5, 10, 20, 50, 100].map(years),
];

/** Labels along the axis between two instants, at least `minGap` apart and on round local times. */
export function ticksBetween(from: number, to: number, zone: string, minGap: number): Tick[] {
  const step = STEPS.find((s) => s.ms >= minGap) ?? years(1000);
  const { unit, by } = step;
  const [a, b] = [toWall(from, zone), toWall(to, zone)];
  const at = (wall: number) => wallToInstant(wall, zone);
  const out: Tick[] = [];
  if (unit === 'minute') {
    const size = by * 60_000;
    for (let w = Math.floor(a / size) * size; w <= b; w += size) {
      const [start] = fromWall(w, zone);
      if (start === undefined) continue; // the hour clocks skip
      out.push({ start, at: start, label: w % DAY === 0 ? weekday(w).slice(0, 3) : clockLabel(w) });
    }
    return out;
  }
  const spans: [number, number, string][] = [];
  if (unit === 'day') {
    for (let w = Math.floor(a / DAY) * DAY; w <= b; w += DAY) spans.push([w, w + DAY, weekday(w).slice(0, 3)]);
  } else if (unit === 'month') {
    const first = year(a) * 12 + Math.floor(new Date(a).getUTCMonth() / by) * by;
    for (let k = first; Date.UTC(Math.floor(k / 12), k % 12) <= b; k += by) {
      const w = Date.UTC(Math.floor(k / 12), k % 12);
      spans.push([w, Date.UTC(Math.floor((k + 1) / 12), (k + 1) % 12), k % 12 === 0 ? String(year(w)) : month(w).slice(0, 3)]);
    }
  } else {
    for (let y = Math.floor(year(a) / by) * by; Date.UTC(y, 0) <= b; y += by) spans.push([Date.UTC(y, 0), Date.UTC(y + 1, 0), String(y)]);
  }
  for (const [w0, w1, label] of spans) {
    const start = at(w0);
    out.push({ start, at: (start + at(w1)) / 2, label });
  }
  return out;
}
