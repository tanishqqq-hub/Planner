import type { Nutrients } from './nutrientTypes';

export type ProviderResult = {
  source: 'openfoodfacts' | 'usda';
  source_id: string;
  name: string;
  brand?: string;
  per100: Nutrients;
  serving?: { label: string; grams?: number };
  url?: string;
  /** rough relevance score, higher first */
  score: number;
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const KEYWORDS: Record<string, string[]> = {
  roti: ['roti', 'chapati', 'phulka'],
  chapati: ['chapati', 'roti', 'phulka'],
  dal: ['dal', 'lentil', 'lentils', 'daal'],
  daal: ['dal', 'lentil', 'lentils'],
  lentil: ['lentil', 'dal', 'daal'],
  poha: ['poha', 'flattened rice', 'beaten rice'],
  idli: ['idli', 'idly'],
  dosa: ['dosa', 'dosai'],
  paneer: ['paneer', 'cottage cheese'],
  curd: ['curd', 'yogurt', 'dahi'],
  dahi: ['dahi', 'curd', 'yogurt'],
  yogurt: ['yogurt', 'yoghurt', 'curd'],
  sabzi: ['sabzi', 'sabji', 'vegetable curry'],
  upma: ['upma'],
  thepla: ['thepla'],
  khichdi: ['khichdi', 'khichadi', 'khichuri'],
  rajma: ['rajma', 'kidney bean', 'kidney beans'],
  chole: ['chole', 'chana masala', 'chickpea curry'],
  chickpea: ['chickpea', 'chole', 'chana'],
  rice: ['rice', 'steamed rice', 'basmati'],
  chicken: ['chicken', 'chicken breast'],
  chai: ['chai', 'tea', 'milk tea'],
  tea: ['tea', 'chai'],
  coffee: ['coffee'],
  sambar: ['sambar', 'sambhar'],
  biryani: ['biryani', 'biriyani'],
  naan: ['naan', 'tandoori naan'],
  puri: ['puri', 'poori'],
  paratha: ['paratha', 'parantho'],
  momo: ['momo', 'momos', 'dumpling'],
  vada: ['vada', 'wada'],
  pakora: ['pakora', 'pakoda'],
  tandoori: ['tandoori', 'tandoor'],
};

/** Expand a query with common Indian synonyms (capped to keep requests small). */
export function expandQuery(q: string): string[] {
  const base = q.trim();
  if (!base) return [];
  const key = base.toLowerCase();
  const syn = KEYWORDS[key] ?? [];
  const terms = [base, ...syn.filter((s) => s.toLowerCase() !== key)].slice(0, 3);
  return terms;
}

export async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Open Food Facts — packaged & generic foods, per-100g basis. */
export async function searchOpenFoodFacts(query: string, _signal?: AbortSignal): Promise<ProviderResult[]> {
  const terms = expandQuery(query);
  const out: ProviderResult[] = [];
  const seen = new Set<string>();
  let okHits = 0;
  for (const term of terms) {
    const url =
      'https://world.openfoodfacts.org/cgi/search.pl?' +
      new URLSearchParams({
        search_terms: term,
        search_simple: '1',
        action: 'process',
        json: '1',
        page_size: '12',
        fields: 'code,product_name,brands,nutriments,serving_quantity,serving_size,url,product_name_en',
      }).toString();
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      okHits++;
      const data = (await res.json()) as any;
      const products: any[] = Array.isArray(data.products) ? data.products : [];
      for (const p of products) {
        const id = String(p.code ?? '');
        const name = String(p.product_name || p.product_name_en || '').trim();
        if (!id || !name || seen.has(id)) continue;
        seen.add(id);
        const n = p.nutriments ?? {};
        const per100: Nutrients = {
          kcal: num(n['energy-kcal_100g']) ?? (num(n['energy_100g']) != null ? Math.round((n['energy_100g'] as number) / 4.184 * 10) / 10 : null),
          kj: num(n['energy_100g']) ?? (num(n['energy-kcal_100g']) != null ? Math.round((n['energy-kcal_100g'] as number) * 4.184 * 10) / 10 : null),
          protein_g: num(n['proteins_100g']),
          carbs_g: num(n['carbohydrates_100g']),
          fat_g: num(n['fat_100g']),
          saturated_fat_g: num(n['saturated-fat_100g']),
          fiber_g: num(n['fiber_100g']),
          sugars_g: num(n['sugars_100g']),
          sodium_mg: num(n['sodium_100g']) != null ? Math.round((n['sodium_100g'] as number) * 1000 * 10) / 10 : null,
          cholesterol_mg: num(n['cholesterol_100g']),
        };
        if (Object.values(per100).every((v) => v == null)) continue;
        const servingGrams = num(p.serving_quantity) || undefined;
        out.push({
          source: 'openfoodfacts',
          source_id: id,
          name,
          brand: p.brands ? String(p.brands).split(',')[0].trim() : undefined,
          per100,
          serving: p.serving_size ? { label: String(p.serving_size), grams: servingGrams } : servingGrams ? { label: `${servingGrams} g`, grams: servingGrams } : undefined,
          url: p.url ? String(p.url) : `https://world.openfoodfacts.org/product/${id}`,
          score: scoreMatch(name, p.brands, query),
        });
      }
    } catch {
      // provider timeout/outage — keep whatever we have
    }
    if (out.length >= 15) break;
  }
  if (okHits === 0) throw new Error('openfoodfacts unavailable');
  return out.sort((a, b) => b.score - a.score).slice(0, 20);
}

/** USDA FoodData Central — generic/nutrient-rich foods. Requires server-side API key. */
export async function searchUsda(query: string, apiKey: string): Promise<ProviderResult[]> {
  const terms = expandQuery(query);
  const out: ProviderResult[] = [];
  const seen = new Set<string>();
  for (const term of terms.slice(0, 2)) {
    const url =
      'https://api.nal.usda.gov/fdc/v1/foods/search?' +
      new URLSearchParams({
        api_key: apiKey,
        query: term,
        pageSize: '10',
        dataType: 'Foundation,SR Legacy',
      }).toString();
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const data = (await res.json()) as any;
      const foods: any[] = Array.isArray(data.foods) ? data.foods : [];
      for (const f of foods) {
        const id = String(f.fdcId ?? '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const map = new Map<number, number>();
        for (const fn of f.foodNutrients ?? []) {
          if (typeof fn.nutrientId === 'number' && typeof fn.value === 'number') map.set(fn.nutrientId, fn.value);
        }
        const kcal = map.get(1008) ?? null;
        const kj = map.get(1062) ?? null;
        const per100: Nutrients = {
          kcal: kcal != null ? Math.round(kcal * 10) / 10 : kj != null ? Math.round((kj / 4.184) * 10) / 10 : null,
          kj: kj != null ? Math.round(kj * 10) / 10 : kcal != null ? Math.round(kcal * 4.184 * 10) / 10 : null,
          protein_g: map.get(1003) ?? null,
          carbs_g: map.get(1005) ?? null,
          fat_g: map.get(1004) ?? null,
          saturated_fat_g: map.get(1258) ?? null,
          fiber_g: map.get(1079) ?? null,
          sugars_g: map.get(2000) ?? map.get(1063) ?? null,
          sodium_mg: map.get(1093) ?? null,
          cholesterol_mg: map.get(1253) ?? null,
        };
        if (Object.values(per100).every((v) => v == null)) continue;
        out.push({
          source: 'usda',
          source_id: id,
          name: String(f.description ?? 'Unknown food'),
          brand: f.brandName ? String(f.brandName) : undefined,
          per100,
          url: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${id}/nutrients`,
          score: scoreMatch(String(f.description ?? ''), f.brandName, query),
        });
      }
    } catch {
      // ignore individual term failures
    }
    if (out.length >= 12) break;
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 15);
}

export function scoreMatch(name: string, brand: unknown, query: string): number {
  const q = query.toLowerCase().trim();
  const n = `${name} ${brand ?? ''}`.toLowerCase();
  let s = 0;
  if (n.includes(q)) s += 10;
  const words = q.split(/\s+/).filter(Boolean);
  for (const w of words) if (n.includes(w)) s += 3;
  if (name.length < 40) s += 1;
  return s;
}
