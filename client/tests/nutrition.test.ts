import { describe, expect, it } from 'vitest';
import { fmtNutrient, kjToKcal, normalizeToPer100, pctOf, scaleNutrients, totalsFor } from '../src/domain/nutrition';
import type { FoodLog, Nutrients } from '../src/domain/types';

const per100: Nutrients = {
  kcal: 100, kj: 418.4, protein_g: 10, carbs_g: 20, fat_g: 5,
  saturated_fat_g: 2, fiber_g: 3, sugars_g: 7, sodium_mg: 300, cholesterol_mg: 10,
};

function log(nutrients: Partial<Nutrients>, id = 'f1'): FoodLog {
  return {
    id, t: 'food_log', date: '2027-01-05', meal: 'Lunch', quantity_g: 100,
    food: { name: 'x', source: 'custom', source_id: 'c', per100 },
    nutrients: { ...per100, ...nutrients },
    created_at: 0, updated_at: 0,
  } as FoodLog;
}

describe('nutrition math', () => {
  it('scaleNutrients scales by grams/100 and rounds', () => {
    const s = scaleNutrients(per100, 50);
    expect(s.kcal).toBe(50);
    expect(s.protein_g).toBe(5);
    expect(s.sodium_mg).toBe(150); // sodium rounds to integer
  });

  it('scaleNutrients keeps nulls null and fills missing energy partner', () => {
    const onlyKj: Nutrients = { ...per100, kcal: null };
    const s = scaleNutrients(onlyKj, 100);
    expect(s.kj).toBe(418.4);
    expect(s.kcal).toBeCloseTo(100, 0); // derived from kj
    const onlyKcal: Nutrients = { ...per100, kj: null };
    expect(scaleNutrients(onlyKcal, 100).kj).toBeCloseTo(418.4, 1);
  });

  it('kjToKcal conversion', () => {
    expect(kjToKcal(418.4)).toBeCloseTo(100, 1);
    expect(kjToKcal(null)).toBeNull();
  });

  it('totalsFor sums only present values (null-aware), no invented zeros for missing', () => {
    const t = totalsFor([
      log({ kcal: 250, protein_g: 20, cholesterol_mg: null }),
      log({ kcal: 150, fiber_g: 6, protein_g: null, cholesterol_mg: null }, 'f2'),
    ]);
    expect(t.kcal).toBe(400);
    expect(t.protein_g).toBe(20);
    expect(t.fiber_g).toBe(9); // 3 + 6, both present
    expect(t.cholesterol_mg).toBeNull(); // never logged -> null, never a fake 0
    expect(t.count).toBe(2);
  });

  it('totalsFor on empty list is zeroed with count 0', () => {
    const t = totalsFor([]);
    expect(t.kcal).toBeNull();
    expect(t.count).toBe(0);
  });

  it('pctOf clamps to 0..100 and guards bad targets', () => {
    expect(pctOf(50, 100)).toBe(50);
    expect(pctOf(150, 100)).toBe(100);
    expect(pctOf(null, 100)).toBe(0);
    expect(pctOf(50, 0)).toBe(0);
  });

  it('fmtNutrient shows em-dash for null (no invented values)', () => {
    expect(fmtNutrient(12.34, 'protein_g')).toBe('12.3 g');
    expect(fmtNutrient(null, 'protein_g')).toBe('—');
    expect(fmtNutrient(undefined, 'kcal')).toBe('—');
  });

  it('normalizeToPer100 converts a serving to per-100 basis', () => {
    const n = normalizeToPer100({ kcal: 150, protein_g: 9 }, 50); // serving 50g
    expect(n.kcal).toBe(300);
    expect(n.protein_g).toBe(18);
  });
});
