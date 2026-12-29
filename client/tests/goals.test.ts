import { describe, expect, it } from 'vitest';
import { derivedFromHabit, goalProgress, goalRemaining, goalStatus, milestonePct, withHistory } from '../src/domain/goals';
import type { Goal, Habit } from '../src/domain/types';

function goal(p: Partial<Goal>): Goal {
  return {
    id: 'g1', t: 'goal', title: 'Run 100 km', start_date: '2027-01-01',
    target_value: 100, current_value: 40, unit: 'km', status: 'Active',
    milestones: [], history: [], created_at: 0, updated_at: 0, ...p,
  } as Goal;
}

describe('goals', () => {
  it('goalProgress is pct of target, capped 0..100', () => {
    expect(goalProgress(goal({}))).toBe(40);
    expect(goalProgress(goal({ current_value: 250 }))).toBe(100);
    expect(goalProgress(goal({ current_value: -5 }))).toBe(0);
    expect(goalProgress(goal({ target_value: 0 }))).toBe(0);
  });

  it('goalRemaining never negative', () => {
    expect(goalRemaining(goal({}))).toBe(60);
    expect(goalRemaining(goal({ current_value: 150 }))).toBe(0);
  });

  it('goalStatus: Done / Paused / Active, due soon flags', () => {
    expect(goalStatus(goal({ current_value: 100 })).label).toBe('Complete');
    expect(goalStatus(goal({ status: 'Paused' })).label).toBe('Paused');
    expect(goalStatus(goal({ target_date: '2027-01-01' }), '2027-01-08')).toMatchObject({ label: 'Overdue', daysLeft: -7 });
    expect(goalStatus(goal({ target_date: '2027-01-10' }), '2027-01-08').daysLeft).toBe(2);
  });

  it('derivedFromHabit computes completion % of habit schedule', () => {
    const h = { id: 'h1', t: 'habit' as const, title: 'Run', start_date: '2027-01-01',
      schedule: { kind: 'daily' as const }, created_at: 0, updated_at: 0,
      log: { '2027-01-01': 'done', '2027-01-02': 'done', '2027-01-03': 'skip' } } as Habit;
    // 3 scheduled days (skip counts as scheduled-but-excluded? here dueOn excludes skip) -> check non-null
    const v = derivedFromHabit(goal({ link_habit: 'h1' }), h, '2027-01-03');
    expect(v).not.toBeNull();
    expect(v).toBeGreaterThan(0);
    expect(derivedFromHabit(goal({}), undefined)).toBeNull();
    expect(derivedFromHabit(goal({ link_habit: 'x' }), h)).toBeNull(); // id mismatch
  });

  it('milestonePct from milestones passed', () => {
    expect(milestonePct(goal({ milestones: [] }))).toBe(40); // falls back to value progress
    expect(milestonePct(goal({
      milestones: [
        { id: 'm1', title: 'a', done_at: '2027-01-02' },
        { id: 'm2', title: 'b' },
      ] as Goal['milestones'],
    }))).toBe(50);
  });

  it('withHistory keeps explicit history and adds current point', () => {
    const g = goal({ history: [{ date: '2027-01-01', value: 10 }] });
    const w = withHistory(g, '2027-01-02');
    expect(w.history.some((p) => p.date === '2027-01-02' && p.value === 40)).toBe(true);
    expect(w.history[0]).toEqual({ date: '2027-01-01', value: 10 });
  });
});
