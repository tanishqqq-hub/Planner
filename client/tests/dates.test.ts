import { describe, expect, it } from 'vitest';
import {
  add, cmp, dateLabel, dow, isValidYmd, last, minutesBetween, monthMatrix,
  rangeInclusive, sleepHours, today, weekStart, ymd,
} from '../src/domain/dates';

describe('dates', () => {
  it('ymd produces local YYYY-MM-DD (no toISOString slicing)', () => {
    const d = new Date(2027, 0, 5, 23, 30); // Jan 5 2027 23:30 local
    expect(ymd(d)).toBe('2027-01-05');
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('add crosses month and year boundaries', () => {
    expect(add('2027-01-31', 1)).toBe('2027-02-01');
    expect(add('2027-12-31', 1)).toBe('2028-01-01');
    expect(add('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('isValidYmd rejects garbage', () => {
    expect(isValidYmd('2027-02-30')).toBe(false);
    expect(isValidYmd('2027-13-01')).toBe(false);
    expect(isValidYmd('nope')).toBe(false);
    expect(isValidYmd('2027-02-28')).toBe(true);
  });

  it('rangeInclusive is ordered and inclusive', () => {
    expect(rangeInclusive('2027-01-30', '2027-02-02')).toEqual([
      '2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02',
    ]);
    expect(rangeInclusive('2027-01-05', '2027-01-04')).toEqual([]);
  });

  it('last(n) returns n days ending today', () => {
    const d7 = last(7);
    expect(d7).toHaveLength(7);
    expect(d7[6]).toBe(today());
    expect(cmp(d7[0], d7[6])).toBeLessThan(0);
  });

  it('dow/weekStart: monday-start weeks', () => {
    expect(dow('2027-01-04')).toBe(1); // Monday
    expect(weekStart('2027-01-06', 'monday')).toBe('2027-01-04');
    expect(weekStart('2027-01-04', 'monday')).toBe('2027-01-04');
    expect(weekStart('2027-01-03', 'monday')).toBe('2026-12-28'); // Sunday -> prev Mon
  });

  it('monthMatrix covers the whole month with full weeks', () => {
    const { weeks } = monthMatrix('2027-02-15', 'monday');
    expect(weeks.length).toBeGreaterThanOrEqual(5);
    const flat = weeks.flat();
    expect(flat[0] <= '2027-02-01').toBe(true);
    expect(flat[flat.length - 1] >= '2027-02-28').toBe(true);
    expect(flat).toContain('2027-02-28');
  });

  it('minutesBetween and sleepHours handle overnight', () => {
    expect(minutesBetween('09:00', '10:30')).toBe(90);
    expect(sleepHours('23:00', '07:00')).toBe(8);
    expect(sleepHours('23:30', '06:15')).toBeCloseTo(6.75, 2);
  });

  it('dateLabel formats explicitly (no timezone surprises)', () => {
    expect(dateLabel('2027-01-05')).toContain('2027');
    expect(dateLabel('2027-01-05')).toContain('5');
  });
});
