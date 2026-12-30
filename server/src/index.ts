import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import { TTLCache } from './cache.js';
import { detailIndian, searchIndian, searchOpenFoodFacts, searchUsda, type ProviderResult } from './providers.js';
import { authConfigured, authRouter } from './authRoutes.js';
import { syncRouter } from './syncRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const USDA_KEY = process.env.USDA_API_KEY || '';
const app = express();

app.disable('x-powered-by');
app.use(cors({ origin: true }));
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

app.use('/api/auth', authRouter);
app.use('/api/sync', syncRouter);

const searchCache = new TTLCache<{ results: ProviderResult[]; sources: string[]; partial?: string }>(10 * 60_000, 300);
const detailCache = new TTLCache<ProviderResult | null>(30 * 60_000, 300);

const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests — please wait a moment and try again.' },
});
app.use('/api/food', limiter);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, auth: authConfigured(), providers: { indian: true, openfoodfacts: true, usda: Boolean(USDA_KEY) } });
});

/**
 * GET /api/food/search?q=…  — searches Open Food Facts always,
 * plus USDA when USDA_API_KEY is configured server-side.
 */
app.get('/api/food/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (!q) return res.status(400).json({ error: 'Missing search query (q).' });

  const cached = searchCache.get(q.toLowerCase());
  if (cached) return res.json({ ...cached, cached: true });

  const sources: string[] = [];
  const errors: string[] = [];
  const tasks: Promise<ProviderResult[]>[] = [
    Promise.resolve(searchIndian(q)).then((r) => (sources.push('indian'), r)),
    searchOpenFoodFacts(q).then((r) => (sources.push('openfoodfacts'), r)),
  ];

  if (USDA_KEY) {
    tasks.push(
      searchUsda(q, USDA_KEY)
        .then((r) => (sources.push('usda'), r))
        .catch(() => (errors.push('usda'), [] as ProviderResult[])),
    );
  }

  const settled = await Promise.allSettled(tasks);
  const results: ProviderResult[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') results.push(...s.value);
    else errors.push('openfoodfacts');
  }

  // de-dupe by source+id, keep best score
  const seen = new Map<string, ProviderResult>();
  for (const r of results) {
    const k = `${r.source}:${r.source_id}`;
    if (!seen.has(k) || seen.get(k)!.score < r.score) seen.set(k, r);
  }
  const merged = [...seen.values()].sort((a, b) => b.score - a.score).slice(0, 25);

  if (merged.length === 0 && errors.length > 0) {
    return res.status(503).json({ error: 'Food data sources are unavailable right now. Try again shortly.' });
  }

  const payload = {
    results: merged,
    sources,
    errors,
    partial: errors.length ? 'Some data sources are unavailable — results may be incomplete.' : undefined,
    notice: 'Nutrition values are database estimates and may vary by brand and preparation.',
  };
  searchCache.set(q.toLowerCase(), payload);
  res.json(payload);
});

/** GET /api/food/detail?source=…&id=… — full record for the detail panel. */
app.get('/api/food/detail', async (req, res) => {
  const source = String(req.query.source || '');
  const id = String(req.query.id || '').slice(0, 64);
  if (!id || (source !== 'openfoodfacts' && source !== 'usda' && source !== 'indian')) {
    return res.status(400).json({ error: 'source must be openfoodfacts|usda|indian and id is required.' });
  }
  if (source === 'indian') {
    return res.json({ result: detailIndian(id) });
  }
  const key = `${source}:${id}`;
  const cached = detailCache.get(key);
  if (cached !== undefined) return res.json({ result: cached, cached: true });

  try {
    if (source === 'openfoodfacts') {
      const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(id)}.json?fields=code,product_name,brands,nutriments,serving_quantity,serving_size,url`;
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`OFS responded ${r.status}`);
      const data = (await r.json()) as any;
      if (!data.product) {
        detailCache.set(key, null);
        return res.json({ result: null });
      }
      const p = data.product;
      const n = p.nutriments ?? {};
      const g = (k: string): number | null => (typeof n[k] === 'number' ? (n[k] as number) : null);
      const per100 = {
        kcal: g('energy-kcal_100g') ?? (g('energy_100g') != null ? Math.round((g('energy_100g') as number) / 4.184 * 10) / 10 : null),
        kj: g('energy_100g') ?? (g('energy-kcal_100g') != null ? Math.round((g('energy-kcal_100g') as number) * 4.184 * 10) / 10 : null),
        protein_g: g('proteins_100g'),
        carbs_g: g('carbohydrates_100g'),
        fat_g: g('fat_100g'),
        saturated_fat_g: g('saturated-fat_100g'),
        fiber_g: g('fiber_100g'),
        sugars_g: g('sugars_100g'),
        sodium_mg: g('sodium_100g') != null ? Math.round((g('sodium_100g') as number) * 1000 * 10) / 10 : null,
        cholesterol_mg: g('cholesterol_100g'),
      };
      const servingGrams = typeof p.serving_quantity === 'number' ? p.serving_quantity : undefined;
      const result: ProviderResult = {
        source: 'openfoodfacts',
        source_id: String(p.code),
        name: String(p.product_name || 'Unknown'),
        brand: p.brands ? String(p.brands).split(',')[0].trim() : undefined,
        per100,
        serving: p.serving_size
          ? { label: String(p.serving_size), grams: servingGrams }
          : servingGrams
            ? { label: `${servingGrams} g`, grams: servingGrams }
            : undefined,
        url: p.url ? String(p.url) : `https://world.openfoodfacts.org/product/${p.code}`,
        score: 10,
      };
      detailCache.set(key, result);
      return res.json({ result });
    }

    // USDA detail
    if (!USDA_KEY) return res.status(503).json({ error: 'USDA is not configured on this server.' });
    const url = `https://api.nal.usda.gov/fdc/v1/food/${encodeURIComponent(id)}?api_key=${encodeURIComponent(USDA_KEY)}`;
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`USDA responded ${r.status}`);
    const f = (await r.json()) as any;
    const map = new Map<number, number>();
    for (const fn of f.foodNutrients ?? []) {
      if (typeof fn.nutrient?.number === 'number' && typeof fn.amount === 'number') map.set(fn.nutrient.number, fn.amount);
      if (typeof fn.nutrientId === 'number' && typeof fn.value === 'number') map.set(fn.nutrientId, fn.value);
    }
    const kcal = map.get(1008) ?? null;
    const kj = map.get(1062) ?? null;
    const result: ProviderResult = {
      source: 'usda',
      source_id: String(f.fdcId),
      name: String(f.description || 'Unknown'),
      brand: f.brandName ? String(f.brandName) : undefined,
      per100: {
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
      },
      url: `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${f.fdcId}/nutrients`,
      score: 10,
    };
    detailCache.set(key, result);
    return res.json({ result });
  } catch (e) {
    return res.status(502).json({ error: `Food provider error: ${(e as Error).message}` });
  }
});

// Serve the built SPA in production
const dist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api]', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`[api] listening on http://localhost:${PORT}`);
  console.log(`[api] providers: openfoodfacts=on, usda=${USDA_KEY ? 'on (key loaded server-side)' : 'off (set USDA_API_KEY to enable)'}`);
});
