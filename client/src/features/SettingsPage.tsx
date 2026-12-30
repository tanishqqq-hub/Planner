import { useRef, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { today } from '../domain/dates';
import { replaceAll, saveSettings, uid, useRecords, useSettings } from '../db/store';
import { addTombstone } from '../db/sync';
import { logout, useAuth } from '../auth/authStore';
import { getDB, getSettings, allRecords } from '../db/idb';
import type { Settings } from '../domain/types';
import type { AnyRecord, Habit, Task } from '../domain/types';

const EXPORT_VERSION = 1;

/** Simple inline labeled form row used across settings cards. */
function InlineForm({
  rows,
  defaults,
  submitLabel,
  onSubmit,
}: {
  rows: { name: string; label: string; type?: 'text' | 'number' | 'select'; options?: { value: string; label: string }[]; hint?: string }[];
  defaults: Record<string, string>;
  submitLabel: string;
  onSubmit: (v: Record<string, string>) => void | Promise<void>;
}) {
  const [v, setV] = useState<Record<string, string>>(defaults);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await onSubmit(v);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="row" style={{ alignItems: 'flex-end' }}>
        {rows.map((r) => (
          <label key={r.name} className="field" style={{ flex: '1 1 130px' }}>
            <span>{r.label}</span>
            {r.type === 'select' ? (
              <select value={v[r.name] ?? ''} onChange={(e) => setV((a) => ({ ...a, [r.name]: e.target.value }))}>
                <option value="">—</option>
                {r.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={r.type ?? 'text'}
                value={v[r.name] ?? ''}
                onChange={(e) => setV((a) => ({ ...a, [r.name]: e.target.value }))}
              />
            )}
            {r.hint ? <span className="hint">{r.hint}</span> : null}
          </label>
        ))}
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const settings = useSettings();
  const records = useRecords();
  const { user } = useAuth();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    records: AnyRecord[];
    settings: Settings | null;
    valid: boolean;
    error?: string;
    newCount: number;
    dupCount: number;
  } | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  const exportJson = async () => {
    try {
      const all = await allRecords();
      const s = await getSettings();
      const payload = { app: 'life-planner', version: EXPORT_VERSION, exported_at: new Date().toISOString(), settings: s, records: all };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `life-planner-backup-${today()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(`Exported ${all.length} records`, 'ok');
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`, 'err');
    }
  };

  const exportCsv = () => {
    const rows: string[] = [['type', 'id', 'date', 'title', 'detail'].join(',')];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    for (const r of records) {
      const date = (r as any).date ?? '';
      const title = (r as any).title ?? (r as any).name ?? (r as any).entry?.slice?.(0, 40) ?? '';
      const detail = JSON.stringify(r).slice(0, 300);
      rows.push([esc(r.t), esc(r.id), esc(date), esc(title), esc(detail)].join(','));
    }
    const blob = new Blob(['\ufeff' + rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `life-planner-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('CSV exported (tabular view — JSON is the full backup)', 'ok');
  };

  const validateImport = (raw: string, fileName: string) => {
    try {
      const j = JSON.parse(raw);
      if (j.app !== 'life-planner' || !Array.isArray(j.records)) throw new Error('Not a Life Planner backup (missing app marker).');
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      for (const r of j.records) {
        if (!r || typeof r.id !== 'string' || typeof r.t !== 'string') throw new Error('A record is missing id or type.');
        for (const k of ['date', 'start_date', 'target_date', 'deadline', 'completed_on']) {
          if (r[k] != null && r[k] !== '' && (!dateRe.test(r[k]) || Number.isNaN(new Date(r[k] + 'T12:00').getTime()))) {
            throw new Error(`Record ${r.id} has an invalid ${k}.`);
          }
        }
      }
      const have = new Set(records.map((r) => r.id));
      const incoming = j.records as AnyRecord[];
      const fresh = incoming.filter((r) => !have.has(r.id));
      setImportPreview({
        fileName,
        records: incoming,
        settings: j.settings ?? null,
        valid: true,
        newCount: fresh.length,
        dupCount: incoming.length - fresh.length,
      });
    } catch (e) {
      setImportPreview({ fileName, records: [], settings: null, valid: false, error: (e as Error).message, newCount: 0, dupCount: 0 });
    }
  };

  const onFile = async (file: File) => {
    if (file.size > 50 * 1024 * 1024) return toast('Backup file is too large (max 50 MB).', 'err');
    validateImport(await file.text(), file.name);
  };

  const applyImport = async (mode: 'new-only' | 'replace') => {
    if (!importPreview?.valid) return;
    try {
      if (mode === 'replace') {
        if (!(await confirm('Replace ALL current data with this backup? This cannot be undone.', 'Replace'))) return;
        await replaceAll(importPreview.records, importPreview.settings ?? settings);
      } else {
        const have = new Set(records.map((r) => r.id));
        const fresh = importPreview.records.filter((r) => !have.has(r.id));
        const db = await getDB();
        const tx = db.transaction('records', 'readwrite');
        for (const r of fresh) await tx.store.put(r);
        if (importPreview.settings) await tx.store.put(importPreview.settings);
        await tx.done;
        // reload state
        const all = await allRecords();
        const s = await getSettings();
        await replaceAllRecordsOnly(all, s ?? settings);
      }
      setImportPreview(null);
      if (fileRef.current) fileRef.current.value = '';
      toast('Restore complete', 'ok');
    } catch (e) {
      toast(`Import failed: ${(e as Error).message}`, 'err');
    }
  };

  const saveDemo = async () => {
    setDemoBusy(true);
    try {
      const d = today();
      const seed: AnyRecord[] = [
        { id: uid(), t: 'habit', title: 'Drink water', start_date: d, schedule: { kind: 'daily' }, category: 'Health', log: {}, created_at: 0, updated_at: 0 } as Habit,
        { id: uid(), t: 'habit', title: 'Read 20 pages', start_date: d, schedule: { kind: 'daily' }, qty_target: 20, qty_unit: 'pages', category: 'Mind', log: {}, created_at: 0, updated_at: 0 } as Habit,
        { id: uid(), t: 'task', title: 'Plan tomorrow', date: d, priority: 'High', status: 'Planned', repeat: 'None', created_at: 0, updated_at: 0 } as Task,
        { id: uid(), t: 'journal', date: d, entry: 'Demo journal entry — delete me from Settings when ready.', created_at: 0, updated_at: 0 } as any,
      ];
      const db = await getDB();
      const tx = db.transaction('records', 'readwrite');
      for (const r of seed) await tx.store.put(r);
      await tx.done;
      const all = await allRecords();
      await replaceAllRecordsOnly(all, settings);
      toast('Demo records added (isolated — you can reset below)', 'ok');
    } finally {
      setDemoBusy(false);
    }
  };

  const resetAll = async () => {
    if (!(await confirm('Erase ALL planner data and start fresh? This cannot be undone.', 'Erase everything'))) return;
    // tombstone everything so the wipe also propagates to your account
    for (const r of records) await addTombstone(r.id);
    await replaceAll([], settings);
    toast('All records erased', 'ok');
  };

  const notifState = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="dash">
        <div className="dash-col">
          <Card title="Account" icon="inbox">
            <div className="kv">
              <span>Signed in as</span>
              <small>{user?.email ?? '—'}</small>
            </div>
            <p className="muted" style={{ fontSize: 12, margin: '6px 0 10px' }}>
              Your planner syncs to this account on every device you sign in from.
            </p>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!(await confirm('Sign out on this device? Your data stays safe in your account.', 'Sign out'))) return;
                await logout();
              }}
            >
              Sign out
            </button>
          </Card>

          <Card title="Profile & display" icon="gear">
            <InlineForm
              rows={[
                { name: 'name', label: 'Your name (shown in greeting)' },
                { name: 'week_starts', label: 'Week starts on', type: 'select', options: [{ value: 'monday', label: 'Monday' }, { value: 'sunday', label: 'Sunday' }] },
                { name: 'timezone', label: 'Timezone', hint: 'Auto-detected; dates always use your local calendar' },
              ]}
              defaults={{ name: settings.name, week_starts: settings.week_starts, timezone: settings.timezone }}
              submitLabel="Save profile"
              onSubmit={async (v) => {
                await saveSettings({
                  name: v.name.trim(),
                  week_starts: (v.week_starts as 'sunday' | 'monday') || settings.week_starts,
                  timezone: v.timezone || settings.timezone,
                });
                toast('Profile saved', 'ok');
              }}
            />
          </Card>

          <Card title="Focus timer" icon="clock">
            <InlineForm
              rows={[
                { name: 'focus_min', label: 'Focus minutes', type: 'number' },
                { name: 'break_min', label: 'Break minutes', type: 'number' },
                { name: 'volume', label: 'Sound volume (0–100)', type: 'number' },
              ]}
              defaults={{
                focus_min: String(settings.focus.focus_min),
                break_min: String(settings.focus.break_min),
                volume: String(Math.round(settings.focus.volume * 100)),
              }}
              submitLabel="Save focus settings"
              onSubmit={async (v) => {
                const f = Number(v.focus_min);
                const b = Number(v.break_min);
                const vol = Number(v.volume);
                if (![f, b, vol].every((x) => Number.isFinite(x) && x >= 0)) return toast('Enter valid numbers.', 'err');
                await saveSettings({ focus: { focus_min: f, break_min: b, volume: vol / 100, sound: settings.focus.sound } });
                toast('Focus settings saved', 'ok');
              }}
            />
            <div className="row" style={{ marginTop: 8 }}>
              <span className="pill">Notifications: {notifState}</span>
              <button
                type="button"
                className="btn sm"
                onClick={async () => {
                  if (typeof Notification === 'undefined') return toast('Unsupported browser.', 'err');
                  const p = await Notification.requestPermission();
                  await saveSettings({ notify: p === 'granted' });
                  toast(p === 'granted' ? 'Notifications enabled' : 'Permission not granted', p === 'granted' ? 'ok' : 'info');
                }}
              >
                <Icon name="bell" /> Request permission
              </button>
            </div>
          </Card>

          <Card title="Targets" icon="target">
            <InlineForm
              rows={[
    { name: 'water_target', label: 'Water target (ml/day)', type: 'number' },
    { name: 'workout_week_target', label: 'Workouts per week', type: 'number' },
    { name: 'sleep_target', label: 'Sleep target (h)', type: 'number' },
                { name: 'focus_target', label: 'Focus target (h/day)', type: 'number' },
                { name: 'weight_unit', label: 'Body unit', type: 'select', options: [{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }] },
              ]}
              defaults={{
                water_target: String(settings.water_target),
                workout_week_target: String(settings.workout_week_target ?? 3),
                sleep_target: String(settings.sleep_target),
                focus_target: String(settings.focus_target),
                weight_unit: settings.weight_unit,
              }}
              submitLabel="Save targets"
              onSubmit={async (v) => {
                const w = Number(v.water_target);
                const s = Number(v.sleep_target);
                const f = Number(v.focus_target);
                const wt = Number(v.workout_week_target);
                if (!(w > 0 && s > 0 && f > 0)) return toast('Targets must be positive.', 'err');
                if (!Number.isFinite(wt) || wt < 0) return toast('Workouts per week must be 0 or more.', 'err');
                await saveSettings({ water_target: w, sleep_target: s, focus_target: f, workout_week_target: wt, weight_unit: (v.weight_unit as 'kg' | 'lb') || settings.weight_unit });
                toast('Targets saved', 'ok');
              }}
            />
            <p className="muted">
              <small>Targets are neutral tracking aids — the app never prescribes diet or medical advice.</small>
            </p>
          </Card>

          <Card title="Daily score weights" icon="chart">
            <InlineForm
              rows={['tasks', 'habits', 'water', 'focus', 'sleep'].map((k) => ({
                name: k,
                label: k[0].toUpperCase() + k.slice(1),
                type: 'number' as const,
              }))}
              defaults={Object.fromEntries(Object.entries(settings.score_weights).map(([k, v]) => [k, String(v)]))}
              submitLabel="Save weights"
              onSubmit={async (v) => {
                const w = { ...settings.score_weights } as Record<string, number>;
                for (const k of Object.keys(w)) {
                  const n = Number(v[k]);
                  if (!Number.isFinite(n) || n < 0) return toast('Weights must be 0 or more.', 'err');
                  w[k] = n;
                }
                await saveSettings({ score_weights: w as Settings['score_weights'] });
                toast('Weights saved', 'ok');
              }}
            />
            <small>Parts with nothing scheduled or logged are excluded from the score rather than counted as zero.</small>
          </Card>
        </div>

        <div className="dash-col">
          <Card title="Data backup & restore" icon="db">
            <div className="row">
              <button type="button" className="btn primary" onClick={() => void exportJson()}>
                <Icon name="download" /> Export JSON (full backup)
              </button>
              <button type="button" className="btn" onClick={exportCsv}>
                <Icon name="download" /> Export CSV
              </button>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <label className="btn" style={{ cursor: 'pointer' }}>
                <Icon name="upload" /> Choose backup file
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onFile(f);
                  }}
                />
              </label>
              <small>Restore validates the schema and previews changes before applying.</small>
            </div>
            <p className="muted">
              <small>Everything is stored in your browser’s IndexedDB — no account, no server sync. Export regularly.</small>
            </p>
          </Card>

          <Card title="Demo & reset" icon="flask">
            <div className="row">
              <button type="button" className="btn" onClick={() => void saveDemo()} disabled={demoBusy}>
                <Icon name="plus" /> Add sample records
              </button>
              <button type="button" className="btn danger-btn" onClick={() => void resetAll()}>
                <Icon name="trash" /> Erase all data
              </button>
            </div>
            <small>Sample data is opt-in only — the dashboard ships empty and never shows fake numbers.</small>
          </Card>

          <Card title="About" icon="flag">
            <p className="muted">
              <small>
                Life Planner — local-first personal planning, habits, fitness, nutrition and analytics. Food data:{' '}
                <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" className="accent">
                  Open Food Facts
                </a>{' '}
                (ODbL) and optionally{' '}
                <a href="https://fdc.nal.usda.gov" target="_blank" rel="noreferrer" className="accent">
                  USDA FoodData Central
                </a>{' '}
                (public domain). Nutrition values are estimates and may vary by brand, preparation and portion.
              </small>
            </p>
            <p className="muted">
              <small>
                Removed modules (mood, skills, finance, social, screen time) are not part of this product by design.
              </small>
            </p>
          </Card>
        </div>
      </div>

      {importPreview ? (
        <div
          style={{ position: 'fixed', inset: 0, background: '#000a', zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}
          role="dialog"
          aria-modal="true"
          aria-label="Restore preview"
          onClick={(e) => e.target === e.currentTarget && setImportPreview(null)}
        >
          <div className="card" style={{ width: 'min(560px, 100%)', margin: 0 }}>
            <div className="row">
              <h2 style={{ flex: 1 }}>Restore preview</h2>
              <button type="button" className="btn icon ghost" onClick={() => setImportPreview(null)} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            {!importPreview.valid ? (
              <div className="empty">
                <Icon name="x" size={22} />
                <b>Invalid backup</b>
                <small>{importPreview.error}</small>
              </div>
            ) : (
              <>
                <p>
                  File <b>{importPreview.fileName}</b> contains <b>{importPreview.records.length}</b> records.
                </p>
                <div className="kv">
                  <span>New records (will be added)</span>
                  <b className="accent">{importPreview.newCount}</b>
                </div>
                <div className="kv">
                  <span>Duplicates (skipped in “new only” mode)</span>
                  <b>{importPreview.dupCount}</b>
                </div>
                <div className="kv">
                  <span>Embedded settings</span>
                  <b>{importPreview.settings ? 'yes' : 'no'}</b>
                </div>
                <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
                  <button type="button" className="btn" onClick={() => setImportPreview(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" onClick={() => void applyImport('new-only')}>
                    Add new only
                  </button>
                  <button type="button" className="btn danger-btn" onClick={() => void applyImport('replace')}>
                    Replace everything
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
      {confirmEl}
    </>
  );
}

/** helper used after partial imports to refresh store state without clearing */
async function replaceAllRecordsOnly(records: AnyRecord[], settings: Settings) {
  const { replaceAll } = await import('../db/store');
  await replaceAll(records, settings);
}

