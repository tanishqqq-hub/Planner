/** Local-timezone calendar date helpers. All app dates are 'YYYY-MM-DD' local. */

export type Ymd = string;

const pad = (n: number) => String(n).padStart(2, '0');

/** Format a Date as a local YYYY-MM-DD (never uses UTC slicing). */
export function ymd(d: Date): Ymd {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): Ymd {
  return ymd(new Date());
}

/** Parse YYYY-MM-DD into a local Date at noon (DST-safe for day arithmetic). */
export function day(s: Ymd): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

export function isValidYmd(s: unknown): s is Ymd {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = day(s);
  return !Number.isNaN(d.getTime()) && ymd(d) === s;
}

/** Add n calendar days. */
export function add(s: Ymd, n: number): Ymd {
  const d = day(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

/** Inclusive list of the last n days ending on `end` (default: today). */
export function last(n: number, end: Ymd = today()): Ymd[] {
  return Array.from({ length: n }, (_, i) => add(end, i - n + 1));
}

/** Inclusive list from start to end. */
export function rangeInclusive(start: Ymd, end: Ymd): Ymd[] {
  const out: Ymd[] = [];
  let c = start;
  let guard = 0;
  while (c <= end && guard++ < 4000) {
    out.push(c);
    c = add(c, 1);
  }
  return out;
}

export function cmp(a: Ymd, b: Ymd): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Day of week, 0 = Sunday … 6 = Saturday. */
export function dow(s: Ymd): number {
  return day(s).getDay();
}

/** Week start for a date given settings: 'sunday' | 'monday'. */
export function weekStart(s: Ymd, startsOn: 'sunday' | 'monday' = 'monday'): Ymd {
  const w = dow(s);
  const back = startsOn === 'monday' ? (w + 6) % 7 : w;
  return add(s, -back);
}

export function monthMatrix(s: Ymd, startsOn: 'sunday' | 'monday' = 'monday'): { start: Ymd; weeks: Ymd[][] } {
  const [y, m] = s.split('-').map(Number);
  const first = `${y}-${pad(m)}-01`;
  const start = weekStart(first, startsOn);
  const daysInMonth = new Date(y, m, 0).getDate();
  const totalCells = Math.ceil((dow(first) + (startsOn === 'monday' ? (7 - dow(first)) % 7 : 0) + daysInMonth) / 7) * 7;
  const all = Array.from({ length: Math.max(42, totalCells) }, (_, i) => add(start, i));
  const weeks: Ymd[][] = [];
  for (let i = 0; i < all.length; i += 7) weeks.push(all.slice(i, i + 7));
  return { start, weeks };
}

export function monthKey(s: Ymd): string {
  return s.slice(0, 7);
}

export function daysInMonth(s: Ymd): number {
  const [y, m] = s.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function quarterStart(s: Ymd): Ymd {
  const [y, m] = s.split('-').map(Number);
  const q = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${pad(q)}-01`;
}

export function yearStart(s: Ymd): Ymd {
  return `${s.slice(0, 4)}-01-01`;
}

/** Relative label used in feeds: Today / Yesterday / Mon 3 Nov etc. */
export function dayLabel(s: Ymd, now: Ymd = today()): string {
  if (s === now) return 'Today';
  if (s === add(now, -1)) return 'Yesterday';
  if (s === add(now, 1)) return 'Tomorrow';
  const d = day(s);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function dateLabel(s: Ymd): string {
  return day(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function shortDate(s: Ymd): string {
  return day(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Minutes between two 'HH:MM' times, handling overnight spans. */
export function minutesBetween(start: string, end: string): number {
  const t = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return (t(end) - t(start) + 1440) % 1440;
}

/** Duration in hours from bedtime/wake_time, crossing midnight correctly. */
export function sleepHours(bedtime: string, wake: string): number {
  return minutesBetween(bedtime, wake) / 60;
}

export function clockTime(d: Date = new Date()): string {
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
