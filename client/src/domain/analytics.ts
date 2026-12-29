import { add, cmp, last, rangeInclusive, today, type Ymd } from './dates';
import { habitsForDate, isDoneOn, logValue, scheduledOn, streak } from './habits';
import { completionStats, isDone, occurs, overdueTasks } from './tasks';
import { totalsFor } from './nutrition';
import { goalProgress } from './goals';
import type { AnyRecord, FocusSession, FoodLog, Habit, ReadingSession, Settings, Sleep, Task, Water, Workout } from './types';

export interface Range {
  from: Ymd;
  to: Ymd;
  label: string;
}

export function rangeFor(preset: '7' | '30' | '90' | 'year' | 'custom', custom?: { from: Ymd; to: Ymd }, now: Ymd = today()): Range {
  switch (preset) {
    case '7':
      return { from: add(now, -6), to: now, label: 'Last 7 days' };
    case '30':
      return { from: add(now, -29), to: now, label: 'Last 30 days' };
    case '90':
      return { from: add(now, -89), to: now, label: 'Last 90 days' };
    case 'year':
      return { from: `${now.slice(0, 4)}-01-01`, to: now, label: `${now.slice(0, 4)} to date` };
    case 'custom':
      return custom && cmp(custom.from, custom.to) <= 0
        ? { ...custom, label: `${custom.from} → ${custom.to}` }
        : { from: add(now, -6), to: now, label: 'Last 7 days' };
  }
}

export function days(range: Range): Ymd[] {
  return rangeInclusive(range.from, range.to);
}

/* ---------------- daily score (weighted, real data only) ---------------- */

export interface DayScore {
  date: Ymd;
  score: number | null;
  parts: { key: string; label: string; value: number | null; pct: number | null }[];
}

export function dayScore(records: AnyRecord[], settings: Settings, d: Ymd): DayScore {
  const tasks = records.filter((r): r is Task => r.t === 'task');
  const habits = records.filter((r): r is Habit => r.t === 'habit');
  const t = completionStats(tasks, d);
  const habitList = habitsForDate(habits, d).filter((h) => logValue(h, d) !== 'skip');
  const hDone = habitList.filter((h) => isDoneOn(h, d)).length;
  const habitPct = habitList.length ? (hDone / habitList.length) * 100 : null;

  const waterRecs = records.filter((r): r is Water => r.t === 'water' && r.date === d);
  const water = waterRecs.reduce((n, r) => n + r.amount, 0);
  const waterPct = waterRecs.length > 0 && settings.water_target > 0 ? Math.min(100, (water / settings.water_target) * 100) : null;

  const focusRecs = records.filter((r): r is FocusSession => r.t === 'focus_session' && r.date === d && r.kind === 'Focus');
  const focusMin = focusRecs.reduce((n, r) => n + r.minutes, 0);
  const focusPct = focusRecs.length > 0 && settings.focus_target > 0 ? Math.min(100, (focusMin / 60 / settings.focus_target) * 100) : null;

  const sleepRec = records.find((r) => r.t === 'sleep' && r.date === d) as
    | { bedtime: string; wake_time: string }
    | undefined;
  let sleepH: number | null = null;
  if (sleepRec?.bedtime && sleepRec?.wake_time) {
    const t2 = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
    sleepH = ((t2(sleepRec.wake_time) - t2(sleepRec.bedtime) + 1440) % 1440) / 60;
  }
  const sleepPct = sleepH != null && settings.sleep_target > 0 ? Math.min(100, (sleepH / settings.sleep_target) * 100) : null;

  const parts = [
    { key: 'tasks', label: 'Tasks', value: t.total ? t.pct : null, pct: t.total ? t.pct : null },
    { key: 'habits', label: 'Habits', value: habitPct, pct: habitPct },
    { key: 'water', label: 'Water', value: waterPct, pct: waterPct },
    { key: 'focus', label: 'Focus', value: focusPct, pct: focusPct },
    { key: 'sleep', label: 'Sleep', value: sleepPct, pct: sleepPct },
  ];
  const w = settings.score_weights;
  const weights: Record<string, number> = {
    tasks: w.tasks, habits: w.habits, water: w.water, focus: w.focus, sleep: w.sleep,
  };
  let num = 0;
  let den = 0;
  for (const p of parts) {
    const weight = weights[p.key] ?? 0;
    if (p.pct != null && weight > 0) {
      num += p.pct * weight;
      den += weight;
    }
  }
  return { date: d, score: den ? Math.round(num / den) : null, parts };
}

/* ---------------- range aggregations ---------------- */

export interface TrendPoint {
  date: Ymd;
  value: number | null;
}

export function series(range: Range, fn: (d: Ymd) => number | null): TrendPoint[] {
  return days(range).map((d) => ({ date: d, value: fn(d) }));
}

export function avg(values: (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v != null && Number.isFinite(v));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function sum(values: (number | null)[]): number {
  return values.reduce<number>((n, v) => n + (v ?? 0), 0);
}

export interface RangeSummary {
  range: Range;
  tasks: { planned: number; completed: number; rate: number | null; overdueNow: number };
  habits: { due: number; done: number; rate: number | null; bestStreak: number; currentBest: number };
  focus: { minutes: number; sessions: number; perDay: number | null };
  workouts: { sessions: number; volume: number; days: number };
  nutrition: { avgKcal: number | null; avgProtein: number | null; avgCarbs: number | null; avgFat: number | null; loggedDays: number };
  water: { avgMl: number | null; totalMl: number; daysLogged: number };
  sleep: { avgHours: number | null; nights: number };
  reading: { pages: number; minutes: number; days: number };
  goals: { active: number; completedInRange: number; avgProgress: number | null };
  scores: { avg: number | null; days: number };
}

export function summarize(records: AnyRecord[], settings: Settings, range: Range): RangeSummary {
  const ds = days(range);
  const inRange = (d?: Ymd) => !!d && d >= range.from && d <= range.to;

  const tasks = records.filter((r): r is Task => r.t === 'task');
  let planned = 0;
  let completed = 0;
  for (const d of ds) {
    for (const t of tasks) {
      if (occurs(t, d)) {
        planned++;
        if (isDone(t, d) || t.status === 'Done') completed++;
      }
    }
  }
  const overdueNow = overdueTasks(tasks, range.to === today() ? today() : today()).length;

  const habits = records.filter((r): r is Habit => r.t === 'habit' && !r.archived);
  let hDue = 0;
  let hDone = 0;
  for (const d of ds) {
    for (const h of habits) {
      if (!scheduledOn(h, d)) continue;
      if (logValue(h, d) === 'skip') continue;
      hDue++;
      if (isDoneOn(h, d)) hDone++;
    }
  }
  const streaks = habits.map((h) => streak(h, today()));

  const focusLogs = records.filter((r): r is FocusSession => r.t === 'focus_session' && inRange((r as FocusSession).date) && r.kind === 'Focus');
  const focusMinutes = focusLogs.reduce((n, r) => n + r.minutes, 0);

  const workouts = records.filter((r): r is Workout => r.t === 'workout' && inRange((r as Workout).date));
  const workoutDays = new Set(workouts.map((w) => w.date)).size;
  const volume = workouts.reduce(
    (n, w) => n + w.exercises.reduce((m, e) => m + e.sets.reduce((s, st) => s + (st.reps ?? 0) * (st.weight ?? 0), 0), 0),
    0,
  );

  const foods = records.filter((r): r is FoodLog => r.t === 'food_log' && inRange(r.date));
  const foodByDay = new Map<Ymd, FoodLog[]>();
  for (const f of foods) {
    const a = foodByDay.get(f.date) ?? [];
    a.push(f);
    foodByDay.set(f.date, a);
  }
  const totals = [...foodByDay.values()].map((a) => totalsFor(a));

  const waters = records.filter((r): r is Water => r.t === 'water' && inRange((r as Water).date));
  const waterByDay = new Map<Ymd, number>();
  for (const w of waters) waterByDay.set(w.date, (waterByDay.get(w.date) ?? 0) + w.amount);

  const sleeps = records.filter((r): r is Sleep => r.t === 'sleep' && inRange((r as Sleep).date));
  const sleepHoursList = sleeps.map((s) => {
    const t = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
    return ((t(s.wake_time) - t(s.bedtime) + 1440) % 1440) / 60;
  });

  const reads = records.filter((r): r is ReadingSession => r.t === 'reading_session' && inRange((r as ReadingSession).date));
  const readDays = new Set(reads.map((r) => r.date)).size;

  const goals = records.filter((r) => r.t === 'goal');
  const completedInRange = goals.filter((g) => g.status === 'Done').length;
  const activeGoals = goals.filter((g) => g.status === 'Active');
  const goalPcts = activeGoals.map(goalProgress);

  const scoreVals = ds.map((d) => dayScore(records, settings, d).score);

  return {
    range,
    tasks: {
      planned,
      completed,
      rate: planned ? Math.round((completed / planned) * 100) : null,
      overdueNow,
    },
    habits: {
      due: hDue,
      done: hDone,
      rate: hDue ? Math.round((hDone / hDue) * 100) : null,
      bestStreak: streaks.length ? Math.max(...streaks.map((s) => s.best)) : 0,
      currentBest: streaks.length ? Math.max(...streaks.map((s) => s.current)) : 0,
    },
    focus: {
      minutes: focusMinutes,
      sessions: focusLogs.length,
      perDay: ds.length ? Math.round((focusMinutes / ds.length) * 10) / 10 : null,
    },
    workouts: { sessions: workouts.length, volume, days: workoutDays },
    nutrition: {
      avgKcal: avg(totals.map((t) => t.kcal)),
      avgProtein: avg(totals.map((t) => t.protein_g)),
      avgCarbs: avg(totals.map((t) => t.carbs_g)),
      avgFat: avg(totals.map((t) => t.fat_g)),
      loggedDays: totals.length,
    },
    water: {
      avgMl: waterByDay.size ? Math.round(sum([...waterByDay.values()]) / waterByDay.size) : null,
      totalMl: sum([...waterByDay.values()]),
      daysLogged: waterByDay.size,
    },
    sleep: {
      avgHours: avg(sleepHoursList),
      nights: sleeps.length,
    },
    reading: {
      pages: reads.reduce((n, r) => n + r.pages, 0),
      minutes: reads.reduce((n, r) => n + (r.minutes ?? 0), 0),
      days: readDays,
    },
    goals: {
      active: activeGoals.length,
      completedInRange,
      avgProgress: goalPcts.length ? Math.round(avg(goalPcts) ?? 0) : null,
    },
    scores: { avg: avg(scoreVals), days: scoreVals.filter((v) => v != null).length },
  };
}

/** Cross-module weekly rollup: per-day mini stats for the range (capped for perf). */
export function dailyRollup(records: AnyRecord[], settings: Settings, range: Range) {
  const ds = days(range);
  const tasks = records.filter((r): r is Task => r.t === 'task');
  const foods = records.filter((r): r is FoodLog => r.t === 'food_log');
  return ds.map((d) => {
    const t = completionStats(tasks, d);
    const dayFoods = foods.filter((f) => f.date === d);
    const totals = totalsFor(dayFoods);
    const water = records.filter((r): r is Water => r.t === 'water' && r.date === d).reduce((n, r) => n + r.amount, 0);
    const focusMin = records
      .filter((r): r is FocusSession => r.t === 'focus_session' && r.date === d && r.kind === 'Focus')
      .reduce((n, r) => n + r.minutes, 0);
    const workout = records.filter((r): r is Workout => r.t === 'workout' && r.date === d).length;
    const sleep = records.find((r) => r.t === 'sleep' && r.date === d) as { bedtime: string; wake_time: string } | undefined;
    let sleepH: number | null = null;
    if (sleep) {
      const tt = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
      sleepH = ((tt(sleep.wake_time) - tt(sleep.bedtime) + 1440) % 1440) / 60;
    }
    return {
      date: d,
      score: dayScore(records, settings, d).score,
      tasksDone: t.done,
      tasksTotal: t.total,
      kcal: totals.kcal,
      protein: totals.protein_g,
      water,
      focusMin,
      workout,
      sleepH,
    };
  });
}

export { last as trailingDays };
