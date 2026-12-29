import { dow, today, type Ymd } from './dates';
import type { Activity, Priority, Task } from './types';

/** Does a recurring task occur on date d? Instances are never stored — evaluated lazily. */
export function occurs(t: Pick<Task, 'date' | 'repeat'>, d: Ymd): boolean {
  if (d < t.date) return false;
  if (t.repeat === 'Daily') return true;
  if (t.repeat === 'Weekdays') return dow(d) >= 1 && dow(d) <= 5;
  if (t.repeat === 'Weekly') return dow(d) === dow(t.date);
  return t.date === d;
}

export function isDone(t: Task, d: Ymd): boolean {
  return !!t.done?.[d];
}

/** Task is overdue when it should have been done by now and wasn't. */
export function isOverdue(t: Task, d: Ymd = today()): boolean {
  if (isDone(t, d)) return false;
  if (t.status === 'Done' || t.status === 'Deferred') return false;
  if (!occurs(t, d)) {
    // single tasks before their date are upcoming, after their date are overdue
    if (t.repeat !== 'None') return false;
    return t.date < d && !isDone(t, t.date);
  }
  return t.date < d && !isDone(t, t.date);
}

/** Today occurrences (done or not). */
export function tasksForDate(all: Task[], d: Ymd): Task[] {
  return all.filter((t) => occurs(t, d));
}

export function overdueTasks(all: Task[], d: Ymd = today()): Task[] {
  return all.filter((t) => isOverdue(t, d));
}

export function upcomingTasks(all: Task[], d: Ymd = today(), withinDays = 30): Task[] {
  const end = new Date(dayOf(d).getTime() + withinDays * 864e5);
  const endY = ymdLocal(end);
  return all
    .filter((t) => {
      if (t.status === 'Done' || t.status === 'Deferred') return false;
      if (t.deadline) return t.deadline >= d && t.deadline <= endY;
      return t.date >= d && t.date <= endY && occurs(t, t.date);
    })
    .sort((a, b) => (a.deadline ?? a.date).localeCompare(b.deadline ?? b.date));
}

function dayOf(s: Ymd) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
function ymdLocal(d: Date): Ymd {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const PRIORITY_RANK: Record<Priority, number> = { MIT: 0, Top3: 1, High: 2, Normal: 3, Low: 4 };

export function byPriority<T extends { priority?: Priority }>(a: T, b: T): number {
  return (PRIORITY_RANK[a.priority ?? 'Normal'] ?? 3) - (PRIORITY_RANK[b.priority ?? 'Normal'] ?? 3);
}

export function byTime<T extends { start_time?: string; date?: string }>(a: T, b: T): number {
  return (a.start_time ?? '99:99').localeCompare(b.start_time ?? '99:99');
}

export function completionStats(tasks: Task[], d: Ymd): { total: number; done: number; pct: number } {
  const list = tasksForDate(tasks, d);
  const done = list.filter((t) => isDone(t, d) || t.status === 'Done').length;
  return { total: list.length, done, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
}

/** Build the day's time-ordered agenda from tasks + activities. */
export interface AgendaItem {
  id: string;
  kind: 'task' | 'activity';
  time?: string;
  title: string;
  done?: boolean;
  priority?: Priority;
  category?: string;
  record: Task | Activity;
}

export function buildAgenda(tasks: Task[], activities: Activity[], d: Ymd): AgendaItem[] {
  const items: AgendaItem[] = [
    ...tasks
      .filter((t) => occurs(t, d))
      .map((t) => ({
        id: t.id,
        kind: 'task' as const,
        time: t.start_time,
        title: t.title,
        done: isDone(t, d) || t.status === 'Done',
        priority: t.priority,
        category: t.category,
        record: t,
      })),
    ...activities
      .filter((a) => a.date === d)
      .map((a) => ({
        id: a.id,
        kind: 'activity' as const,
        time: a.start_time,
        title: a.title,
        done: false,
        category: a.category,
        record: a,
      })),
  ];
  return items.sort((a, b) => {
    if (a.time && b.time) return a.time.localeCompare(b.time);
    if (a.time) return -1;
    if (b.time) return 1;
    return (a.kind === 'task' ? 0 : 1) - (b.kind === 'task' ? 0 : 1);
  });
}
