import { describe, expect, it } from 'vitest';
import { consistency, isDoneOn, nextLogValue, scheduledOn, streak } from '../src/domain/habits';
import type { Habit } from '../src/domain/types';

function habit(p: Partial<Habit>): Habit {
  return {
    id: 'h1', t: 'habit', title: 'Water', start_date: '2027-01-01',
    schedule: { kind: 'daily' }, created_at: 0, updated_at: 0, ...p,
  } as Habit;
}

describe('habit scheduling', () => {
  it('daily/weekdays/weekends/custom', () => {
    expect(scheduledOn(habit({}), '2027-01-09')).toBe(true); // Sat
    expect(scheduledOn(habit({ schedule: { kind: 'weekdays' } }), '2027-01-09')).toBe(false);
    expect(scheduledOn(habit({ schedule: { kind: 'weekdays' } }), '2027-01-11')).toBe(true); // Mon
    expect(scheduledOn(habit({ schedule: { kind: 'weekends' } }), '2027-01-09')).toBe(true);
    expect(scheduledOn(habit({ schedule: { kind: 'custom', days: [3] } }), '2027-01-06')).toBe(true); // Wed
    expect(scheduledOn(habit({}), '2026-12-31')).toBe(false); // before start
    expect(scheduledOn(habit({ archived: true }), '2027-01-05')).toBe(false);
  });

  it('isDoneOn: done flag, quantity vs target', () => {
    expect(isDoneOn(habit({ log: { '2027-01-05': 'done' } }), '2027-01-05')).toBe(true);
    expect(isDoneOn(habit({ log: { '2027-01-05': 'skip' } }), '2027-01-05')).toBe(false);
    expect(isDoneOn(habit({ log: { '2027-01-05': 20 }, qty_target: 20 }), '2027-01-05')).toBe(true);
    expect(isDoneOn(habit({ log: { '2027-01-05': 19 }, qty_target: 20 }), '2027-01-05')).toBe(false);
    expect(isDoneOn(habit({ log: { '2027-01-05': 1 } }), '2027-01-05')).toBe(true); // no target -> any >0
    expect(isDoneOn(habit({}), '2027-01-05')).toBe(false);
  });

  it('streak counts consecutive done days, skips do not break', () => {
    const h = habit({
      start_date: '2027-01-01',
      log: {
        '2027-01-02': 'done', '2027-01-03': 'done',
        '2027-01-04': 'skip',
        '2027-01-05': 'done', '2027-01-06': 'done',
      },
    });
    const s = streak(h, '2027-01-06');
    expect(s.unit).toBe('days');
    expect(s.current).toBe(4); // 2 + skip + 2
    expect(s.best).toBe(4);
  });

  it('streak stops at a gap; future days never counted', () => {
    const h = habit({
      start_date: '2027-01-01',
      log: { '2027-01-01': 'done', '2027-01-02': 'done', '2027-01-04': 'done' },
    });
    const s = streak(h, '2027-01-04'); // gap on 01-03 breaks current
    expect(s.current).toBe(1);
    expect(s.best).toBe(2);
    // future done logs don't extend current
    const h2 = habit({ start_date: '2027-01-01', log: { '2027-01-04': 'done' } });
    expect(streak(h2, '2027-01-03').current).toBe(0);
  });

  it('consistency pct over window', () => {
    const h = habit({ start_date: '2027-01-01', log: { '2027-01-01': 'done', '2027-01-02': 'done' } });
    const c = consistency(h, 2, '2027-01-02');
    expect(c.pct).toBe(100);
  });

  it('nextLogValue cycles done -> skip -> clear for qty habits', () => {
    expect(nextLogValue(undefined)).toBe('done');
    expect(nextLogValue('done')).toBe('skip');
    expect(nextLogValue('skip')).toBe('');
    expect(nextLogValue(5)).toBe('done');
  });
});
