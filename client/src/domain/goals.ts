import { cmp, today, type Ymd } from './dates';
import { consistency } from './habits';
import type { Goal, Habit } from './types';

export function goalProgress(g: Goal): number {
  if (g.status === 'Done') return 100;
  const from = historyFirst(g);
  const target = Number(g.target_value);
  const current = Number(g.current_value);
  if (!Number.isFinite(target) || target === from) {
    return 0;
  }
  const pct = ((current - from) / (target - from)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function historyFirst(g: Goal): number {
  if (g.history && g.history.length > 0) {
    const first = [...g.history].sort((a, b) => cmp(a.date, b.date))[0];
    if (Number.isFinite(first.value)) return first.value;
  }
  return 0;
}

export function goalRemaining(g: Goal): number {
  const rem = Number(g.target_value) - Number(g.current_value);
  return Math.max(0, rem);
}

export interface GoalStatus {
  pct: number;
  remaining: number;
  label: 'Complete' | 'Overdue' | 'On track' | 'At risk' | 'Not started' | 'Paused';
  daysLeft: number | null;
}

export function goalStatus(g: Goal, now: Ymd = today()): GoalStatus {
  const pct = goalProgress(g);
  const remaining = goalRemaining(g);
  const daysLeft = g.target_date ? Math.round((dayN(g.target_date) - dayN(now)) / 864e5) : null;
  if (g.status === 'Paused') return { pct, remaining, label: 'Paused', daysLeft };
  if (g.status === 'Done' || (pct >= 100 && remaining === 0)) return { pct, remaining, label: 'Complete', daysLeft };
  if (g.target_date && g.target_date < now && pct < 100) return { pct, remaining, label: 'Overdue', daysLeft };
  if (pct <= 0) return { pct, remaining, label: 'Not started', daysLeft };
  if (daysLeft != null && daysLeft >= 0) {
    const paceNeeded = daysLeft === 0 ? remaining : remaining / daysLeft;
    const elapsed = Math.max(1, Math.round((dayN(now) - dayN(g.start_date || now)) / 864e5));
    const made = Number(g.current_value) - historyFirst(g);
    const pace = made / elapsed;
    return { pct, remaining, label: pace >= paceNeeded ? 'On track' : 'At risk', daysLeft };
  }
  return { pct, remaining, label: 'On track', daysLeft };
}

function dayN(s: Ymd): number {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * Optional derivation: progress of a goal linked to a habit = habit consistency
 * over the goal window, capped at 100. Only used when link_habit is set AND
 * no manual value has been recorded for today (manual always wins).
 */
export function derivedFromHabit(g: Goal, h: Habit | undefined, now: Ymd = today()): number | null {
  if (!g.link_habit || !h || h.id !== g.link_habit) return null;
  const days = Math.max(1, Math.min(365, Math.round((dayN(now) - dayN(g.start_date || now)) / 864e5) + 1));
  const c = consistency(h, days, now);
  return c.pct;
}

export function milestonePct(g: Goal): number {
  if (!g.milestones.length) return goalProgress(g);
  const done = g.milestones.filter((m) => m.done_at).length;
  return Math.round((done / g.milestones.length) * 100);
}

/** Push a progress history point (dedupes same-day updates). */
export function withHistory(g: Goal, now: Ymd = today()): Goal {
  const history = (g.history ?? []).filter((h) => h.date !== now);
  history.push({ date: now, value: Number(g.current_value) });
  return { ...g, history };
}

export function daysBetween(a: Ymd, b: Ymd): number {
  return Math.round((dayN(b) - dayN(a)) / 864e5);
}
