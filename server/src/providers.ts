import type { Nutrients } from './nutrientTypes';

export type ProviderResult = {
  source: 'openfoodfacts' | 'usda' | 'indian';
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

/* ---------------- Local Indian dish tables (vendored CSVs) ----------------
 * server/data/indian-dishes.csv  - 1015 dishes, Indian Nutrient Databank (INDB) mirror, per 100 g
 * server/data/katori-dishes.csv  - 63 dishes, Katori dataset (CC BY 4.0, getkatori.com), per 100 g
 * Served from our own disk: no runtime third-party dependency.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export const INDIAN_ATTRIBUTION = {
  indb: 'Indian dish data: Indian Nutrient Databank (INDB) via open mirror',
  katori: 'Data: Katori Indian food nutrition dataset, getkatori.com/data (CC BY 4.0)',
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const csvNum = (s: string | undefined): number | null => {
  if (s == null) return null;
  const n = Number(s.trim());
  return Number.isFinite(n) ? n : null;
};

type IndianRow = {
  id: string;
  name: string;
  lower: string;
  per100: Nutrients;
  serving?: { label: string; grams?: number };
  url?: string;
};

let indianRows: IndianRow[] | null = null;

function dataDir(): string {
  // works from tsx (server/src) and compiled (server/dist)
  return path.resolve(moduleDir, '../data');
}

function loadIndianRows(): IndianRow[] {
  if (indianRows) return indianRows;
  const rows: IndianRow[] = [];
  const dir = dataDir();

  // --- INDB processed dishes ---
  const indbPath = path.join(dir, 'indian-dishes.csv');
  if (fs.existsSync(indbPath)) {
    const lines = fs.readFileSync(indbPath, 'utf8').split(/\r?\n/).filter(Boolean);
    for (let i = 1; i < lines.length; i++) {
      const c = parseCsvLine(lines[i]);
      const name = (c[0] ?? '').trim();
      if (!name) continue;
      const kcal = csvNum(c[1]);
      const carbs = csvNum(c[2]);
      const protein = csvNum(c[3]);
      const fat = csvNum(c[4]);
      const sugars = csvNum(c[5]);
      const fiber = csvNum(c[6]);
      const sodium = csvNum(c[7]);
      if (kcal == null && protein == null && carbs == null && fat == null) continue;
      rows.push({
        id: `indb:${i}`,
        name,
        lower: name.toLowerCase(),
        per100: {
          kcal,
          kj: kcal != null ? Math.round(kcal * 4.184 * 10) / 10 : null,
          protein_g: protein,
          carbs_g: carbs,
          fat_g: fat,
          saturated_fat_g: null,
          fiber_g: fiber,
          sugars_g: sugars,
          sodium_mg: sodium,
          cholesterol_mg: null,
        },
      });
    }
  }

  // --- Katori dishes (CC BY 4.0); home preparation preferred over duplicates ---
  const katoriPath = path.join(dir, 'katori-dishes.csv');
  if (fs.existsSync(katoriPath)) {
    const lines = fs.readFileSync(katoriPath, 'utf8').split(/\r?\n/).filter(Boolean);
    const bySlug = new Map<string, IndianRow>();
    for (let i = 1; i < lines.length; i++) {
      const c = parseCsvLine(lines[i]);
      const name = (c[0] ?? '').trim();
      const slug = (c[1] ?? '').trim() || String(i);
      const prep = (c[3] ?? '').trim();
      const kcal = csvNum(c[11]);
      const protein = csvNum(c[12]);
      const carbs = csvNum(c[13]);
      const fat = csvNum(c[14]);
      if (!name || kcal == null) continue;
      const servingLabel = (c[4] ?? '').trim();
      const servingG = csvNum(c[5]);
      const row: IndianRow = {
        id: `katori:${slug}`,
        name,
        lower: name.toLowerCase(),
        per100: {
          kcal,
          kj: Math.round(kcal * 4.184 * 10) / 10,
          protein_g: protein,
          carbs_g: carbs,
          fat_g: fat,
          saturated_fat_g: null,
          fiber_g: null,
          sugars_g: null,
          sodium_mg: null,
          cholesterol_mg: null,
        },
        serving: servingLabel ? { label: servingLabel, grams: servingG ?? undefined } : undefined,
        url: (c[18] ?? c[17] ?? '').trim() || undefined,
      };
      const existing = bySlug.get(slug);
      if (!existing || prep === 'home') bySlug.set(slug, row);
    }
    for (const r of bySlug.values()) rows.push(r);
  }

  indianRows = rows;
  return rows;
}

/** Search the local Indian dish tables. Always succeeds if data files are present. */
export function searchIndian(query: string): ProviderResult[] {
  const rows = loadIndianRows();
  const terms = expandQuery(query).map((t) => t.toLowerCase()).filter((t) => t.length >= 2);
  if (!terms.length) return [];
  const hits: { row: IndianRow; score: number }[] = [];
  for (const row of rows) {
    let best = 0;
    for (const t of terms) {
      if (!row.lower.includes(t)) continue;
      let s = scoreMatch(row.name, undefined, query);
      if (row.lower === t) s += 6;
      else if (row.lower.startsWith(t)) s += 3;
      if (s > best) best = s;
    }
    if (best > 0) hits.push({ row, score: best });
  }
  hits.sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name));
  return hits.slice(0, 10).map(({ row, score }) => ({
    source: 'indian' as const,
    source_id: row.id,
    name: row.name,
    per100: row.per100,
    serving: row.serving,
    url: row.url,
    score: Math.round(score * 10) / 10,
  }));
}

/** Look up a vendored Indian dish by its source_id (for /api/food/detail). */
export function indianRowCount(): number {
  return loadIndianRows().length;
}

export function detailIndian(sourceId: string): ProviderResult | null {
  const rows = loadIndianRows();
  const row = rows.find((r) => r.id === sourceId);
  if (!row) return null;
  return {
    source: 'indian',
    source_id: row.id,
    name: row.name,
    per100: row.per100,
    serving: row.serving,
    url: row.url,
    score: 10,
  };
}
