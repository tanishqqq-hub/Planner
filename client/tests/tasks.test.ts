import { describe, expect, it } from 'vitest';
import { completionStats, isDone, isOverdue, occurs, overdueTasks, tasksForDate, upcomingTasks } from '../src/domain/tasks';
import type { Task } from '../src/domain/types';

function task(p: Partial<Task>): Task {
  return {
    id: 't1', t: 'task', title: 'x', date: '2027-01-05', priority: 'Normal',
    status: 'Planned', repeat: 'None', created_at: 0, updated_at: 0,
    ...p,
  } as Task;
}

describe('task recurrence & overdue', () => {
  it('occurs: None matches only its own date', () => {
    const t = task({ repeat: 'None' });
    expect(occurs(t, '2027-01-05')).toBe(true);
    expect(occurs(t, '2027-01-06')).toBe(false);
    expect(occurs(t, '2027-01-04')).toBe(false); // before start never occurs
  });

  it('occurs: Daily from date onward', () => {
    const t = task({ repeat: 'Daily' });
    expect(occurs(t, '2027-01-04')).toBe(false);
    expect(occurs(t, '2027-01-05')).toBe(true);
    expect(occurs(t, '2028-06-01')).toBe(true);
  });

  it('occurs: Weekdays only Mon-Fri', () => {
    const t = task({ repeat: 'Weekdays', date: '2027-01-04' }); // Monday
    expect(occurs(t, '2027-01-04')).toBe(true); // Mon
    expect(occurs(t, '2027-01-05')).toBe(true); // Tue
    expect(occurs(t, '2027-01-09')).toBe(false); // Sat
    expect(occurs(t, '2027-01-10')).toBe(false); // Sun
    expect(occurs(t, '2027-01-11')).toBe(true); // next Mon
  });

  it('occurs: Weekly on the same weekday', () => {
    const t = task({ repeat: 'Weekly', date: '2027-01-05' }); // Tuesday
    expect(occurs(t, '2027-01-12')).toBe(true); // next Tue
    expect(occurs(t, '2027-01-06')).toBe(false); // Wed
  });

  it('done map is date-keyed; status Done hides overdue', () => {
    const t = task({ done: { '2027-01-05': true } });
    expect(isDone(t, '2027-01-05')).toBe(true);
    expect(isDone(t, '2027-01-06')).toBe(false);
    expect(isOverdue(t, '2027-01-06')).toBe(false); // was done on its date
    expect(isOverdue(task({}), '2027-01-06')).toBe(true);
    expect(isOverdue(task({ status: 'Done' }), '2027-01-06')).toBe(false);
    expect(isOverdue(task({ status: 'Deferred' }), '2027-01-06')).toBe(false);
    expect(isOverdue(task({ date: '2027-01-10' }), '2027-01-06')).toBe(false); // future
    expect(isOverdue(task({ date: '2027-01-05', done: { '2027-01-05': true } }), '2027-01-09')).toBe(false); // done single task
  });

  it('tasksForDate filters by occurrence', () => {
    const list = [
      task({ id: 'a', date: '2027-01-05' }),
      task({ id: 'b', date: '2027-01-05', repeat: 'Daily' }),
      task({ id: 'c', date: '2027-01-20' }),
    ];
    expect(tasksForDate(list, '2027-01-06').map((t) => t.id)).toEqual(['b']);
  });

  it('overdueTasks / completionStats / upcomingTasks', () => {
    const list = [
      task({ id: 'late', date: '2027-01-01' }),
      task({ id: 'today', date: '2027-01-05', done: { '2027-01-05': true } }),
      task({ id: 'soon', date: '2027-01-15' }),
    ];
    expect(overdueTasks(list, '2027-01-05').map((t) => t.id)).toEqual(['late']);
    const s = completionStats(list, '2027-01-05');
    expect(s).toEqual({ total: 1, done: 1, pct: 100 });
    expect(upcomingTasks(list, '2027-01-05', 14).map((t) => t.id)).toEqual(['today', 'soon']);
  });
});
