import type { FoodLog, Nutrients } from './types';

export const NUTRIENT_KEYS = [
  'kcal',
  'kj',
  'protein_g',
  'carbs_g',
  'fat_g',
  'saturated_fat_g',
  'fiber_g',
  'sugars_g',
  'sodium_mg',
  'cholesterol_mg',
] as const;

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: 'Energy',
  kj: 'Energy',
  protein_g: 'Protein',
  carbs_g: 'Carbohydrates',
  fat_g: 'Total fat',
  saturated_fat_g: 'Saturated fat',
  fiber_g: 'Fibre',
  sugars_g: 'Total sugars',
  sodium_mg: 'Sodium',
  cholesterol_mg: 'Cholesterol',
};

export const NUTRIENT_UNITS: Record<NutrientKey, string> = {
  kcal: 'kcal',
  kj: 'kJ',
  protein_g: 'g',
  carbs_g: 'g',
  fat_g: 'g',
  saturated_fat_g: 'g',
  fiber_g: 'g',
  sugars_g: 'g',
  sodium_mg: 'mg',
  cholesterol_mg: 'mg',
};

export const emptyNutrients = (): Nutrients => ({
  kcal: null,
  kj: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  saturated_fat_g: null,
  fiber_g: null,
  sugars_g: null,
  sodium_mg: null,
  cholesterol_mg: null,
});

export const KJ_PER_KCAL = 4.184;

/** Convert kJ → kcal (correct factor). Returns null for null. */
export function kjToKcal(kj: number | null): number | null {
  if (kj == null || !Number.isFinite(kj)) return null;
  return round1(kj / KJ_PER_KCAL);
}

/** Convert kcal → kJ. */
export function kcalToKj(kcal: number | null): number | null {
  if (kcal == null || !Number.isFinite(kcal)) return null;
  return round1(kcal * KJ_PER_KCAL);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
export function round(n: number, p = 1): number {
  const f = 10 ** p;
  return Math.round(n * f) / f;
}

/**
 * Scale per-100g nutrients to a gram amount.
 * null in → null out (missing nutrients are NEVER treated as zero).
 */
export function scaleNutrients(per100: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  const out = emptyNutrients();
  for (const k of NUTRIENT_KEYS) {
    const v = per100[k];
    out[k] = v == null || !Number.isFinite(v) ? null : round(v * f, k === 'sodium_mg' ? 0 : 1);
  }
  // keep both energy fields consistent when only one is present
  if (out.kcal == null && out.kj != null) out.kcal = kjToKcal(out.kj);
  if (out.kj == null && out.kcal != null) out.kj = kcalToKj(out.kcal);
  return out;
}

/**
 * Build a per-100g basis from a provider payload that may be serving-based.
 * If serving grams are known, normalize; otherwise treat values as per-serving
 * and keep serving metadata for display.
 */
export function normalizeToPer100(values: Partial<Nutrients>, servingGrams?: number): Nutrients {
  const base = { ...emptyNutrients(), ...values };
  if (servingGrams && servingGrams > 0 && servingGrams !== 100) {
    const f = 100 / servingGrams;
    const out = emptyNutrients();
    for (const k of NUTRIENT_KEYS) {
      const v = base[k];
      out[k] = v == null ? null : round(v * f, 1);
    }
    if (out.kcal == null && out.kj != null) out.kcal = kjToKcal(out.kj);
    if (out.kj == null && out.kcal != null) out.kj = kcalToKj(out.kcal);
    return out;
  }
  if (base.kcal == null && base.kj != null) base.kcal = kjToKcal(base.kj);
  if (base.kj == null && base.kcal != null) base.kj = kcalToKj(base.kcal);
  return base;
}

export interface DailyTotals {
  kcal: number | null;
  kj: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  saturated_fat_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
  cholesterol_mg: number | null;
  count: number;
}

/** Sum logged entries. A nutrient stays null if NO entry provides it (not 0). */
export function totalsFor(logs: FoodLog[]): DailyTotals {
  const out: DailyTotals = {
    kcal: 0, kj: 0, protein_g: 0, carbs_g: 0, fat_g: 0, saturated_fat_g: 0,
    fiber_g: 0, sugars_g: 0, sodium_mg: 0, cholesterol_mg: 0, count: logs.length,
  };
  const seen = new Set<NutrientKey>();
  for (const log of logs) {
    for (const k of NUTRIENT_KEYS) {
      const v = log.nutrients?.[k];
      if (v != null && Number.isFinite(v)) {
        (out as any)[k] = (out[k] ?? 0) + v;
        seen.add(k);
      }
    }
  }
  for (const k of NUTRIENT_KEYS) {
    if (!seen.has(k)) (out as any)[k] = null;
    else (out as any)[k] = round(out[k] as number, 1);
  }
  return out;
}

export function mealTotals(logs: FoodLog[]): DailyTotals {
  return totalsFor(logs);
}

/** Display helper: null → em dash (never shows 0 for missing data). */
export function fmtNutrient(v: number | null | undefined, key: NutrientKey): string {
  if (v == null) return '—';
  const unit = NUTRIENT_UNITS[key];
  if (key === 'kcal' || key === 'kj') return `${Math.round(v)} ${unit}`;
  return `${round(v, 1)} ${unit}`;
}

export function pctOf(value: number | null, target: number): number {
  if (value == null || !Number.isFinite(value) || target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / target) * 100)));
}

/** Merge duplicate-provider hits are handled by caller; this guards malformed payloads. */
export function isUsableNutrients(n: unknown): n is Partial<Nutrients> {
  if (!n || typeof n !== 'object') return false;
  const o = n as Record<string, unknown>;
  return NUTRIENT_KEYS.some((k) => typeof o[k] === 'number' && Number.isFinite(o[k]));
}
