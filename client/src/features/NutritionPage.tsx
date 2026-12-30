import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, Ring, Skeleton, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { today, type Ymd } from '../domain/dates';
import {
  NUTRIENT_LABELS,
  NUTRIENT_KEYS,
  fmtNutrient,
  pctOf,
  round,
  scaleNutrients,
  totalsFor,
  type NutrientKey,
} from '../domain/nutrition';
import { removeRecord, saveRecord, saveSettings, uid, useRecords, useSettings } from '../db/store';
import type { FoodLog, FoodRef, Meal, Nutrients, SavedMeal } from '../domain/types';

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; results: FoodHit[]; notice?: string; cached?: boolean }
  | { status: 'error'; message: string };

interface FoodHit {
  source: 'openfoodfacts' | 'usda' | 'indian';
  source_id: string;
  name: string;
  brand?: string;
  per100: Nutrients;
  serving?: { label: string; grams?: number };
  url?: string;
}

const MEALS: Meal[] = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];

export function NutritionPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();

  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [detail, setDetail] = useState<FoodHit | null>(null);
  const [tab, setTab] = useState<'diary' | 'recent' | 'saved'>('diary');
  const [editingTargets, setEditingTargets] = useState(false);
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState('');
  const [usdaOn, setUsdaOn] = useState<boolean | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => alive && setUsdaOn(Boolean(d?.providers?.usda)))
      .catch(() => alive && setUsdaOn(false));
    return () => {
      alive = false;
    };
  }, []);

  const logs = useMemo(() => records.filter((r): r is FoodLog => r.t === 'food_log' && r.date === date), [records, date]);
  const allLogs = useMemo(() => records.filter((r): r is FoodLog => r.t === 'food_log'), [records]);
  const savedMeals = useMemo(() => records.filter((r): r is SavedMeal => r.t === 'saved_meal'), [records]);
  const totals = totalsFor(logs);

  const runSearch = async (q: string) => {
    const term = q.trim();
    if (!term) return;
    if (term.length < 2) return toast('Type at least 2 characters.', 'err');
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSearch({ status: 'loading' });
    setLastQuery(term);
    try {
      const res = await fetch(`/api/food/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Search failed (${res.status})`);
      }
      const data = await res.json();
      setSearch({
        status: 'ok',
        results: (data.results ?? []) as FoodHit[],
        notice: data.partial,
        cached: data.cached,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setSearch({
        status: 'error',
        message:
          (e as Error).message.includes('Failed to fetch')
            ? 'Could not reach the food service. Check your connection and the API server, then try again.'
            : (e as Error).message,
      });
    }
  };

  // enter-to-search (explicit submit; no hammering of rate-limited APIs)
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const openDetail = async (hit: FoodHit) => {
    setDetail(hit);
  };

  const logFood = async (opts: { hit: FoodHit; grams: number; meal: Meal }) => {
    const { hit, grams, meal } = opts;
    if (!Number.isFinite(grams) || grams <= 0) return toast('Enter a positive gram amount.', 'err');
    if (grams > 10000) return toast('That portion looks too large — enter grams up to 10 000.', 'err');
    const nutrients = scaleNutrients(hit.per100, grams);
    await saveRecord({
      id: uid(),
      t: 'food_log',
      date,
      meal,
      quantity_g: round(grams, 1),
      food: {
        name: hit.name,
        brand: hit.brand,
        source: hit.source,
        source_id: hit.source_id,
        per100: hit.per100,
        serving: hit.serving,
        url: hit.url,
      },
      nutrients,
      created_at: 0,
      updated_at: 0,
    } as FoodLog);
    toast(`Added to ${meal}`, 'ok');
    setDetail(null);
    setQuery('');
    setSearch({ status: 'idle' });
  };

  const removeLog = async (l: FoodLog) => {
    if (await confirm(`Remove “${l.food.name}” from ${l.meal}? Totals recalculate immediately.`, 'Delete')) {
      await removeRecord(l.id);
      toast('Entry removed', 'ok');
    }
  };

  const duplicateLog = async (l: FoodLog) => {
    await saveRecord({ ...l, id: uid(), created_at: 0, updated_at: Date.now() } as FoodLog);
    toast('Entry duplicated', 'ok');
  };

  const saveAsMeal = async (name: string) => {
    if (!logs.length) return toast('Log some foods first.', 'err');
    const clean = name.trim();
    if (!clean) return toast('Give the meal a name.', 'err');
    await saveRecord({
      id: uid(),
      t: 'saved_meal',
      name: clean,
      items: logs.map((l) => ({ food: l.food, quantity_g: l.quantity_g })),
      created_at: 0,
      updated_at: 0,
    } as SavedMeal);
    toast(`Saved “${clean}” — reusable from the Saved tab`, 'ok');
  };

  const logSavedMeal = async (m: SavedMeal, meal: Meal) => {
    for (const item of m.items) {
      await saveRecord({
        id: uid(),
        t: 'food_log',
        date,
        meal,
        quantity_g: item.quantity_g,
        food: item.food,
        nutrients: scaleNutrients(item.food.per100, item.quantity_g),
        created_at: 0,
        updated_at: 0,
      } as FoodLog);
    }
    toast(`Added “${m.name}” to ${meal}`, 'ok');
    setTab('diary');
  };

  // recent & frequent from own history only
  const recent = useMemo(() => {
    const byKey = new Map<string, { ref: FoodRef; count: number; last: Ymd }>();
    for (const l of [...allLogs].sort((a, b) => b.date.localeCompare(a.date))) {
      const k = `${l.food.source}:${l.food.source_id}`;
      const cur = byKey.get(k);
      if (cur) cur.count++;
      else byKey.set(k, { ref: l.food, count: 1, last: l.date });
    }
    return [...byKey.values()].sort((a, b) => b.last.localeCompare(a.last)).slice(0, 20);
  }, [allLogs]);
  const frequent = useMemo(() => [...recent].sort((a, b) => b.count - a.count).slice(0, 12), [recent]);

  const targets = settings.nutrition as { kcal: number; protein_g: number; carbs_g: number; fat_g: number } & Partial<Record<NutrientKey, number>>;
  const quickLog = (hit: FoodHit, grams: number, meal: Meal) => void logFood({ hit, grams, meal });

  return (
    <>
      <PageHeader
        title="Nutrition"
        showDate
        actions={
          <>
            <button type="button" className="btn" onClick={() => setEditingTargets(true)}>
              <Icon name="target" /> Targets
            </button>
            <button type="button" className="btn" onClick={() => setDate(today())} disabled={date === today()}>
              Today
            </button>
          </>
        }
      />

      {/* daily totals */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ gap: 22, alignItems: 'center' }}>
          <Ring pct={pctOf(totals.kcal, targets.kcal)} label={totals.kcal == null ? '—' : String(Math.round(totals.kcal))} sub={`of ${targets.kcal} kcal`} />
          <div style={{ flex: 1, minWidth: 220 }}>
            {(['protein_g', 'carbs_g', 'fat_g'] as NutrientKey[]).map((k) => (
              <div key={k}>
                <div className="kv">
                  <span>{NUTRIENT_LABELS[k]}</span>
                  <small>
                    {totals[k] == null ? '—' : `${round(totals[k]!, 1)} g`} / {targets[k]} g
                  </small>
                </div>
                <Bar pct={pctOf(totals[k], targets[k] ?? 0)} />
              </div>
            ))}
            <div className="kv">
              <small>
                {logs.length} entries · {totals.kcal == null ? 'no calories logged' : `${Math.max(0, targets.kcal - Math.round(totals.kcal))} kcal remaining`}
              </small>
              <button type="button" className="btn sm" onClick={() => setEditingTargets(true)}>
                Edit targets
              </button>
            </div>
          </div>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          <small>
            Database values are estimates and may vary by brand, preparation and portion. Missing nutrients show “—”, never zero.{' '}
            {search.status === 'ok' && search.cached ? 'Search results are cached briefly to respect provider rate limits.' : ''}
          </small>
        </p>
      </div>

      <div className="dash">
        <div className="dash-col">
          <Tabs<Exclude<typeof tab, 'saved'>>
            value={tab === 'saved' ? 'diary' : tab}
            onChange={(v) => setTab(v)}
            options={[
              { value: 'diary', label: `Diary (${logs.length})` },
              { value: 'recent', label: 'Recent' },
            ]}
          />

          {tab === 'diary' ? (
            <>
              {MEALS.map((meal) => {
                const items = logs.filter((l) => l.meal === meal);
                const sub = totalsFor(items);
                return (
                  <Card
                    key={meal}
                    title={meal}
                    icon="food"
                    actions={
                      <span className="pill">{sub.kcal == null ? '—' : `${Math.round(sub.kcal)} kcal`}</span>
                    }
                  >
                    {items.length === 0 ? (
                      <small className="muted">Nothing logged for {meal.toLowerCase()}.</small>
                    ) : (
                      items.map((l) => (
                        <div key={l.id} className="item">
                          <span className="grow">
                            <div className="title">
                              {l.food.name} {l.food.brand ? <small>· {l.food.brand}</small> : null}
                            </div>
                            <div className="sub">
                              {l.quantity_g} g · {fmtNutrient(l.nutrients.kcal, 'kcal')}
                              {l.nutrients.protein_g != null ? ` · P ${l.nutrients.protein_g}g` : ''}
                              {l.nutrients.carbs_g != null ? ` · C ${l.nutrients.carbs_g}g` : ''}
                              {l.nutrients.fat_g != null ? ` · F ${l.nutrients.fat_g}g` : ''}
                              {' · '}
                              <span className="pill">{l.food.source === 'usda' ? 'USDA' : l.food.source === 'indian' ? 'Indian tables' : 'Open Food Facts'}</span>
                            </div>
                          </span>
                          <button type="button" className="btn sm" onClick={() => setEditingEntry(l.id)} aria-label="Edit entry">
                            <Icon name="edit" />
                          </button>
                          <button type="button" className="btn sm" onClick={() => void duplicateLog(l)} aria-label="Duplicate entry" title="Duplicate">
                            <Icon name="copy" />
                          </button>
                          <button type="button" className="btn sm danger-btn" onClick={() => void removeLog(l)} aria-label="Delete entry">
                            <Icon name="trash" />
                          </button>
                        </div>
                      ))
                    )}
                  </Card>
                );
              })}
              <Card title="Save this day’s combination" icon="copy">
                <div className="row">
                  <input placeholder="Meal name, e.g. Usual breakfast" aria-label="Saved meal name" style={{ flex: 1, minWidth: 180 }} id="saved-meal-name" />
                  <button type="button" className="btn" onClick={() => {
                    const el = document.getElementById('saved-meal-name') as HTMLInputElement | null;
                    void saveAsMeal(el?.value ?? '');
                  }}>
                    Save from diary
                  </button>
                  <span className="spacer" />
                  <button type="button" className="btn sm" onClick={() => setTab('saved')}>
                    Saved meals ({savedMeals.length})
                  </button>
                </div>
              </Card>
            </>
          ) : (
            <>
              <Card title="Recently logged (from your history)" icon="clock">
                {recent.length === 0 ? (
                  <Empty icon="food" title="No history yet" hint="Foods you log will appear here for one-tap re-logging." />
                ) : (
                  recent.map((r) => (
                    <div key={`${r.ref.source}:${r.ref.source_id}`} className="item">
                      <span className="grow">
                        <div className="title">{r.ref.name}</div>
                        <div className="sub">
                          {r.ref.brand ? `${r.ref.brand} · ` : ''}
                          logged {r.count}× · last {r.last}
                        </div>
                      </span>
                      {MEALS.slice(0, 4).map((m) => (
                        <button key={m} type="button" className="btn sm" onClick={() => quickLog(r.ref as FoodHit, 100, m)} title={`Add 100 g to ${m}`}>
                          +100g {m.slice(0, 5)}
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </Card>
              <Card title="Frequently logged" icon="repeat">
                {frequent.length === 0 ? (
                  <small className="muted">Nothing yet.</small>
                ) : (
                  <div className="row tight">
                    {frequent.map((r) => (
                      <button key={`${r.ref.source}:${r.ref.source_id}`} type="button" className="btn sm" onClick={() => setDetail(r.ref as FoodHit)}>
                        {r.ref.name} <span className="pill">×{r.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
              <Card title="Saved meals / combinations" icon="copy">
                {savedMeals.length === 0 ? (
                  <Empty icon="copy" title="No saved meals" hint="Save a day’s combination from the Diary tab to reuse it." />
                ) : (
                  savedMeals.map((m) => (
                    <div key={m.id} className="item">
                      <span className="grow">
                        <div className="title">{m.name}</div>
                        <div className="sub">{m.items.length} items · {Math.round(m.items.reduce((n, i) => n + (i.food.per100.kcal ?? 0) * (i.quantity_g / 100), 0))} kcal per serving</div>
                      </span>
                      <select aria-label={`Meal for ${m.name}`} defaultValue="Lunch" id={`meal-${m.id}`}>
                        {MEALS.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn sm primary"
                        onClick={() => {
                          const sel = document.getElementById(`meal-${m.id}`) as HTMLSelectElement | null;
                          void logSavedMeal(m, (sel?.value as Meal) || 'Lunch');
                        }}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        className="btn sm danger-btn"
                        aria-label="Delete saved meal"
                        onClick={async () => {
                          if (await confirm(`Delete saved meal “${m.name}”?`, 'Delete')) {
                            await removeRecord(m.id);
                            toast('Deleted', 'ok');
                          }
                        }}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  ))
                )}
              </Card>
            </>
          )}
        </div>

        {/* search column */}
        <div className="dash-col">
          <Card title="Food search" icon="search">
            <form onSubmit={onSubmit} className="row">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search foods, e.g. roti, oats, paneer…"
                aria-label="Search foods"
                style={{ flex: 1, minWidth: 150 }}
              />
              <button type="submit" className="btn primary" disabled={search.status === 'loading'}>
                {search.status === 'loading' ? 'Searching…' : 'Search'}
              </button>
            </form>
            <small>
              Explicit search (no type-ahead) keeps us within provider rate limits.
            </small>
            <div className="row tight">
              <span className="pill ok">Open Food Facts</span>
              <span className={`pill ${usdaOn ? 'info' : ''}`}>
                USDA {usdaOn === null ? '…' : usdaOn ? 'on' : 'off — set USDA_API_KEY on the server'}
              </span>
              <button type="button" className="btn sm ghost" onClick={() => void runSearch(lastQuery || query)} disabled={!lastQuery && !query}>
                <Icon name="refresh" /> Retry
              </button>
            </div>

            {search.status === 'loading' ? (
              <div style={{ marginTop: 8 }}>
                <Skeleton lines={4} />
              </div>
            ) : search.status === 'error' ? (
              <div className="empty" style={{ marginTop: 8 }}>
                <Icon name="x" size={22} />
                <b>Search unavailable</b>
                <small>{search.message}</small>
                <button type="button" className="btn sm" onClick={() => void runSearch(lastQuery || query)}>
                  Try again
                </button>
              </div>
            ) : search.status === 'ok' ? (
              search.results.length === 0 ? (
                <div className="empty" style={{ marginTop: 8 }}>
                  <Icon name="search" size={22} />
                  <b>No reliable match found</b>
                  <small>
                    Nothing in the connected databases matches “{lastQuery}”. Try a simpler or English term — coverage for home-cooked
                    Indian dishes is limited and we never invent nutrition values.
                  </small>
                </div>
              ) : (
                <div style={{ marginTop: 8 }}>
                  {search.notice ? <p className="muted">{search.notice}</p> : null}
                  <small>
                    {search.results.length} results for “{lastQuery}” {search.cached ? '· cached' : ''}
                  </small>
                  {search.results.map((r) => (
                    <button key={`${r.source}:${r.source_id}`} type="button" className="food-res" onClick={() => void openDetail(r)} style={{ marginTop: 6 }}>
                      <span style={{ flex: 1 }}>
                        <div className="title">{r.name}</div>
                        <div className="sub">
                          {r.brand ? `${r.brand} · ` : ''}
                          <span className="pill">{r.source === 'usda' ? 'USDA FoodData Central' : r.source === 'indian' ? 'Indian Food Tables' : 'Open Food Facts'}</span>
                        </div>
                        <div className="sub">
                          {r.per100.kcal != null ? `${Math.round(r.per100.kcal)} kcal/100 g` : 'kcal —'}
                          {r.per100.protein_g != null ? ` · P ${r.per100.protein_g}g` : ''}
                          {r.per100.carbs_g != null ? ` · C ${r.per100.carbs_g}g` : ''}
                          {r.per100.fat_g != null ? ` · F ${r.per100.fat_g}g` : ''}
                        </div>
                      </span>
                      <Icon name="right" />
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="empty" style={{ marginTop: 8 }}>
                <Icon name="food" size={22} />
                <b>Search the food database</b>
                <small>Results show brand, source and per-100 g nutrition. Pick one, enter grams, choose a meal.</small>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* food detail / logging panel */}
      {detail ? (
        <FoodDetailDialog
          hit={detail}
          date={date}
          onClose={() => setDetail(null)}
          onLog={logFood}
        />
      ) : null}

      {editingEntry ? (
        <EntryEditDialog
          entry={logs.find((l) => l.id === editingEntry) ?? allLogs.find((l) => l.id === editingEntry)!}
          onClose={() => setEditingEntry(null)}
          onSave={async (grams, meal) => {
            const l = allLogs.find((x) => x.id === editingEntry)!;
            const g = Number(grams);
            if (!Number.isFinite(g) || g <= 0) return toast('Enter a positive gram amount.', 'err');
            await saveRecord({
              ...l,
              quantity_g: round(g, 1),
              meal,
              nutrients: scaleNutrients(l.food.per100, g),
              updated_at: Date.now(),
            } as FoodLog);
            toast('Entry updated — totals recalculated', 'ok');
            setEditingEntry(null);
          }}
        />
      ) : null}

      {editingTargets ? (
        <RecordForm
          open
          title="Nutrition targets"
          fields={[
            { name: 'kcal', label: 'Daily energy (kcal)', type: 'number', required: true, min: 0 },
            { name: 'protein_g', label: 'Protein (g)', type: 'number', required: true, min: 0 },
            { name: 'carbs_g', label: 'Carbohydrates (g)', type: 'number', required: true, min: 0 },
            { name: 'fat_g', label: 'Fat (g)', type: 'number', required: true, min: 0 },
          ]}
          initial={{ kcal: String(targets.kcal), protein_g: String(targets.protein_g), carbs_g: String(targets.carbs_g), fat_g: String(targets.fat_g) }}
          onClose={() => setEditingTargets(false)}
          onSubmit={async (v) => {
            const n = ['kcal', 'protein_g', 'carbs_g', 'fat_g'].map((k) => Number(v[k]));
            if (n.some((x) => !Number.isFinite(x) || x < 0)) return toast('Targets must be non-negative numbers.', 'err');
            await saveSettings({ nutrition: { kcal: n[0], protein_g: n[1], carbs_g: n[2], fat_g: n[3] } });
            setEditingTargets(false);
            toast('Targets saved', 'ok');
          }}
        />
      ) : null}
      {confirmEl}
    </>
  );
}

function FoodDetailDialog({
  hit,
  date,
  onClose,
  onLog,
}: {
  hit: FoodHit;
  date: Ymd;
  onClose: () => void;
  onLog: (o: { hit: FoodHit; grams: number; meal: Meal }) => Promise<void>;
}) {
  const [grams, setGrams] = useState(String(hit.serving?.grams ?? 100));
  const [meal, setMeal] = useState<Meal>(() => {
    const h = new Date().getHours();
    if (h < 11) return 'Breakfast';
    if (h < 16) return 'Lunch';
    if (h < 21) return 'Dinner';
    return 'Snacks';
  });
  const [busy, setBusy] = useState(false);
  const g = Number(grams);
  const valid = Number.isFinite(g) && g > 0 && g <= 10000;
  const scaled = valid ? scaleNutrients(hit.per100, g) : null;

  const keys: NutrientKey[] = [...NUTRIENT_KEYS];

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}
      role="dialog"
      aria-modal="true"
      aria-label={`Log ${hit.name}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="card" style={{ width: 'min(640px, 100%)', maxHeight: '90vh', overflowY: 'auto', margin: 0 }}>
        <div className="row">
          <h2 style={{ flex: 1 }}>
            {hit.name} {hit.brand ? <small>· {hit.brand}</small> : null}
          </h2>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="row tight">
          <span className="pill ok">{hit.source === 'usda' ? 'USDA FoodData Central' : hit.source === 'indian' ? 'Indian Food Tables' : 'Open Food Facts'}</span>
          {hit.serving ? <span className="pill">serving: {hit.serving.label}</span> : null}
          {hit.url ? (
            <a className="pill info" href={hit.url} target="_blank" rel="noreferrer">
              View source
            </a>
          ) : null}
        </div>

        <h3 style={{ marginTop: 14 }}>Nutrition per 100 g (basis for all calculations)</h3>
        <div className="nut-grid">
          {keys.map((k) => (
            <div key={k} className="nut-cell">
              <div className="v">{fmtNutrient(hit.per100[k], k)}</div>
              <div className="k">{NUTRIENT_LABELS[k]}</div>
            </div>
          ))}
        </div>
        <p className="muted">
          <small>
            “—” means the provider does not supply this nutrient — it is not counted as zero. Values are estimates and may vary by brand
            and preparation.
          </small>
        </p>

        <div className="divider" />

        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            <span>Amount (grams)</span>
            <input type="number" min={1} max={10000} step="any" value={grams} onChange={(e) => setGrams(e.target.value)} aria-label="Amount in grams" />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Meal</span>
            <select value={meal} onChange={(e) => setMeal(e.target.value as Meal)} aria-label="Meal">
              {MEALS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Logging date</span>
            <input value={date} readOnly aria-label="Logging date" />
          </label>
        </div>
        {hit.serving?.grams ? (
          <div className="row tight">
            <small>Quick portions:</small>
            {[1, 0.5, 2].map((x) => (
              <button key={x} type="button" className="btn sm" onClick={() => setGrams(String(round(hit.serving!.grams! * x, 0)))}>
                {x} serving ({round(hit.serving!.grams! * x, 0)} g)
              </button>
            ))}
          </div>
        ) : null}

        <h3 style={{ marginTop: 14 }}>
          For {valid ? g : '—'} g
        </h3>
        {scaled ? (
          <div className="nut-grid">
            {keys.map((k) => (
              <div key={k} className="nut-cell">
                <div className="v">{fmtNutrient(scaled[k], k)}</div>
                <div className="k">{NUTRIENT_LABELS[k]}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="danger">Enter a positive amount up to 10 000 g.</p>
        )}

        <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onLog({ hit, grams: g, meal });
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="plus" /> Add to {meal}
          </button>
        </div>
      </div>
    </div>
  );
}

function EntryEditDialog({
  entry,
  onClose,
  onSave,
}: {
  entry: FoodLog;
  onClose: () => void;
  onSave: (grams: string, meal: Meal) => Promise<void>;
}) {
  const [grams, setGrams] = useState(String(entry.quantity_g));
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [busy, setBusy] = useState(false);
  const scaled = scaleNutrients(entry.food.per100, Number(grams) || 0);
  return (
    <div
      style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}
      role="dialog"
      aria-modal="true"
      aria-label="Edit food entry"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="card" style={{ width: 'min(520px, 100%)', margin: 0 }}>
        <div className="row">
          <h2 style={{ flex: 1 }}>Edit {entry.food.name}</h2>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            <span>Grams</span>
            <input type="number" min={1} step="any" value={grams} onChange={(e) => setGrams(e.target.value)} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Meal</span>
            <select value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
              {MEALS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="nut-grid" style={{ marginTop: 10 }}>
          {(['kcal', 'protein_g', 'carbs_g', 'fat_g'] as NutrientKey[]).map((k) => (
            <div key={k} className="nut-cell">
              <div className="v">{fmtNutrient(scaled[k], k)}</div>
              <div className="k">{NUTRIENT_LABELS[k]}</div>
            </div>
          ))}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(grams, meal);
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

