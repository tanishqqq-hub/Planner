import { describe, expect, it } from 'vitest';
import { avg, days, dayScore, rangeFor, series, summarize, sum } from '../src/domain/analytics';
import { DEFAULT_SETTINGS, type AnyRecord, type Settings, type Task, type Water } from '../src/domain/types';

const settings = { ...DEFAULT_SETTINGS, id: 's', t: 'settings' as const, created_at: 0, updated_at: 0 } as Settings;

describe('analytics', () => {
  it('rangeFor presets are inclusive and ordered', () => {
    const r7 = rangeFor('7', undefined, '2027-01-10');
    expect(r7.from).toBe('2027-01-04');
    expect(r7.to).toBe('2027-01-10');
    expect(days(r7)).toHaveLength(7);
    const yr = rangeFor('year', undefined, '2027-03-02');
    expect(yr.from).toBe('2027-01-01');
    expect(days(yr)).toHaveLength(61); // Jan31+Feb28+Mar2
    const custom = rangeFor('custom', { from: '2027-01-01', to: '2027-01-03' }, '2027-05-05');
    expect(days(custom)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('dayScore: only scheduled parts count; nothing scheduled -> neutral', () => {
    const empty = dayScore([], settings, '2027-01-05');
    expect(empty.parts.every((p) => p.pct === null)).toBe(true);
    expect(empty.score).toBeNull(); // all parts excluded -> no fake score

    const task: Task = {
      id: 't', t: 'task', title: 'x', date: '2027-01-05', priority: 'Normal',
      status: 'Planned', repeat: 'None', created_at: 0, updated_at: 0,
      done: { '2027-01-05': true },
    };
    const water: Water = { id: 'w', t: 'water', date: '2027-01-05', amount: 2500, created_at: 0, updated_at: 0 };
    const s = dayScore([task, water], settings, '2027-01-05');
    expect(s.parts.find((p) => p.key === 'tasks')?.pct).toBe(100);
    expect(s.parts.find((p) => p.key === 'water')?.pct).toBe(100);
    expect(s.parts.find((p) => p.key === 'habits')?.pct).toBeNull(); // no habits at all
    expect(s.score).toBeGreaterThan(90);
  });

  it('dayScore water capped at target', () => {
    const water: Water = { id: 'w', t: 'water', date: '2027-01-05', amount: 99999, created_at: 0, updated_at: 0 };
    const s = dayScore([water], settings, '2027-01-05');
    expect(s.parts.find((p) => p.key === 'water')?.pct).toBe(100);
  });

  it('series/avg/sum helpers', () => {
    const pts = series({ from: '2027-01-01', to: '2027-01-03', label: 'x' }, (d) => (d === '2027-01-02' ? 5 : null));
    expect(pts).toEqual([
      { date: '2027-01-01', value: null },
      { date: '2027-01-02', value: 5 },
      { date: '2027-01-03', value: null },
    ]);
    expect(avg([1, null, 3])).toBe(2);
    expect(avg([null])).toBeNull();
    expect(sum([1, null, 3])).toBe(4);
  });

  it('summarize counts planned/completed tasks and water in range', () => {
    const records: AnyRecord[] = [
      { id: 't1', t: 'task', title: 'a', date: '2027-01-02', priority: 'Normal', status: 'Planned', repeat: 'None', created_at: 0, updated_at: 0, done: { '2027-01-02': true } } as Task,
      { id: 't2', t: 'task', title: 'b', date: '2027-01-03', priority: 'Normal', status: 'Planned', repeat: 'None', created_at: 0, updated_at: 0 } as Task,
      { id: 'w', t: 'water', date: '2027-01-02', amount: 500, created_at: 0, updated_at: 0 } as Water,
    ];
    const s = summarize(records, settings, { from: '2027-01-01', to: '2027-01-07', label: 'x' });
    expect(s.tasks.planned).toBe(2);
    expect(s.tasks.completed).toBe(1);
    expect(s.water.totalMl).toBe(500);
  });
});
