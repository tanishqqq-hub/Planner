import { add, dow, isValidYmd, last, today, type Ymd } from './dates';
import type { Habit, HabitLogValue } from './types';

/** Is the habit scheduled to be performed on date d? Future dates are never "missed". */
export function scheduledOn(h: Habit, d: Ymd): boolean {
  if (h.archived) return false;
  const start = h.start_date || d;
  if (d < start) return false;
  const w = dow(d);
  const s = h.schedule;
  switch (s.kind) {
    case 'daily':
      return true;
    case 'weekdays':
      return w >= 1 && w <= 5;
    case 'weekends':
      return w === 0 || w === 6;
    case 'custom':
      return s.days.includes(w);
    case 'weekly':
      // scheduled if at least one occurrence remains this week (handled by streak logic);
      // for day-level display we mark days where log exists or week not yet complete
      return true;
    default:
      return true;
  }
}

export function logValue(h: Habit, d: Ymd): HabitLogValue | undefined {
  return h.log?.[d];
}

export function isDoneOn(h: Habit, d: Ymd): boolean {
  const v = logValue(h, d);
  if (v === 'done') return true;
  if (typeof v === 'number') {
    return h.qty_target != null ? v >= h.qty_target : v > 0;
  }
  return false;
}

/** Days due on d (scheduled and not skipped). For weekly-target habits, any day in week counts toward target. */
export function dueOn(h: Habit, d: Ymd): boolean {
  if (h.schedule.kind === 'weekly') {
    return scheduledOn(h, d);
  }
  return scheduledOn(h, d) && logValue(h, d) !== 'skip';
}

export interface StreakInfo {
  current: number;
  best: number;
  /** for weekly habits: current/best weeks meeting the target */
  unit: 'days' | 'weeks';
}

function weekKeyOf(d: Ymd, weekStarts: 'sunday' | 'monday' = 'monday'): Ymd {
  const w = dow(d);
  const back = weekStarts === 'monday' ? (w + 6) % 7 : w;
  return add(d, -back);
}

/**
 * Streak computation.
 * - Future dates never break or count.
 * - Skipped days don't break the streak.
 * - Weekly-target habits count consecutive weeks meeting the target.
 */
export function streak(h: Habit, now: Ymd = today()): StreakInfo {
  const start = h.start_date && isValidYmd(h.start_date) ? h.start_date : now;
  if (h.schedule.kind === 'weekly') {
    const target = h.schedule.times || 1;
    const byWeek = new Map<Ymd, number>();
    for (const [d, v] of Object.entries(h.log ?? {})) {
      if (!isValidYmd(d) || d > now || v === 'skip') continue;
      const k = weekKeyOf(d);
      const n = typeof v === 'number' ? v : v === 'done' ? 1 : 0;
      byWeek.set(k, (byWeek.get(k) ?? 0) + n);
    }
    let cur = 0;
    let best = 0;
    let run = 0;
    let w = weekKeyOf(start);
    const thisWeek = weekKeyOf(now);
    while (w <= thisWeek) {
      if ((byWeek.get(w) ?? 0) >= target) {
        run++;
        best = Math.max(best, run);
        if (w === thisWeek) cur = run;
      } else if (w < thisWeek) {
        run = 0;
      }
      w = add(w, 7);
    }
    // current streak: walk back from this week while weeks meet target
    cur = 0;
    let c = thisWeek;
    while (c >= weekKeyOf(start) && (byWeek.get(c) ?? 0) >= target) {
      cur++;
      c = add(c, -7);
    }
    return { current: cur, best, unit: 'weeks' };
  }

  let best = 0;
  let run = 0;
  // walk from start to today to compute best streak (future never counted)
  let d = start;
  let guard = 0;
  while (d <= now && guard++ < 3650) {
    if (scheduledOn(h, d)) {
      if (isDoneOn(h, d)) {
        run++;
        best = Math.max(best, run);
      } else if (d < now && logValue(h, d) !== 'skip') {
        run = 0;
      }
    }
    d = add(d, 1);
  }
  // current streak: walk back from today while days are done/skipped
  let cur = 0;
  let c = now;
  guard = 0;
  while (c >= start && guard++ < 3650) {
    if (scheduledOn(h, c)) {
      if (isDoneOn(h, c)) cur++;
      else if (logValue(h, c) === 'skip') {
        // skip doesn't break; keep walking
      } else break;
    }
    c = add(c, -1);
  }
  return { current: cur, best, unit: 'days' };
}

export interface Consistency {
  due: number;
  done: number;
  pct: number | null;
  missed: Ymd[];
}

/** Completion rate over the trailing `days` window (only scheduled, non-future days). */
export function consistency(h: Habit, days = 30, now: Ymd = today()): Consistency {
  const window = last(days, now).filter((d) => d >= (h.start_date || d));
  const due: Ymd[] = [];
  const missed: Ymd[] = [];
  let done = 0;
  for (const d of window) {
    if (h.schedule.kind === 'weekly') continue; // handled per-week below
    if (!scheduledOn(h, d)) continue;
    if (logValue(h, d) === 'skip') continue;
    due.push(d);
    if (isDoneOn(h, d)) done++;
    else if (d < now) missed.push(d);
  }
  if (h.schedule.kind === 'weekly') {
    const target = h.schedule.times || 1;
    const startWeek = weekKeyOf(window[0] ?? now);
    const endWeek = weekKeyOf(now);
    let w = startWeek;
    let weeks = 0;
    let met = 0;
    while (w <= endWeek) {
      weeks++;
      const count = Object.entries(h.log ?? {}).reduce((n, [d, v]) => {
        if (v === 'skip' || !isValidYmd(d)) return n;
        if (weekKeyOf(d) !== w) return n;
        return n + (typeof v === 'number' ? v : v === 'done' ? 1 : 0);
      }, 0);
      if (count >= target) met++;
      w = add(w, 7);
    }
    return { due: weeks, done: met, pct: weeks ? Math.round((met / weeks) * 100) : null, missed: [] };
  }
  return { due: due.length, done, pct: due.length ? Math.round((done / due.length) * 100) : null, missed };
}

/** Today's habit list (scheduled on d), excluding archived. */
export function habitsForDate(all: Habit[], d: Ymd): Habit[] {
  return all.filter((h) => !h.archived && scheduledOn(h, d));
}

/** Toggle cycle: none -> done -> skip -> none (quantity habits: set number instead). */
export function nextLogValue(current: HabitLogValue | undefined): HabitLogValue | '' {
  if (current === 'done') return 'skip';
  if (current === 'skip') return '';
  return 'done';
}

export function completionOn(all: Habit[], d: Ymd): { total: number; done: number; pct: number | null } {
  const list = habitsForDate(all, d).filter((h) => logValue(h, d) !== 'skip');
  const done = list.filter((h) => isDoneOn(h, d)).length;
  return { total: list.length, done, pct: list.length ? Math.round((done / list.length) * 100) : null };
}
