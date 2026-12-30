import { useSyncExternalStore } from 'react';
import { allRecords, deleteRecords, ensureSettings, getDB, getSettings, putRecords, uid } from './idb';
import { addTombstone, schedulePush } from './sync';
import type { AnyRecord, RecordType, Settings } from '../domain/types';

interface State {
  ready: boolean;
  error: string | null;
  records: AnyRecord[];
  settings: Settings;
}

const initial: State = {
  ready: false,
  error: null,
  records: [],
  settings: ensureSettings(null),
};

let state: State = initial;
const listeners = new Set<() => void>();

function emit(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getState(): State {
  return state;
}

/** Load everything once at boot. */
export async function initStore(): Promise<void> {
  try {
    const [records, settings] = await Promise.all([allRecords(), getSettings()]);
    emit({ ready: true, error: null, records, settings: ensureSettings(settings) });
  } catch {
    emit({
      ready: true,
      error:
        'Storage is unavailable. Open this app in a normal (not private/incognito) window and allow site data.',
    });
  }
}

export function useStore(): State {
  return useSyncExternalStore(subscribe, getState, getState);
}

export function useRecords(): AnyRecord[] {
  return useStore().records;
}

export function useSettings(): Settings {
  return useStore().settings;
}

export function recordsOfType<T extends AnyRecord>(type: RecordType): T[] {
  return state.records.filter((r) => r.t === type) as T[];
}

function withTimestamps<T extends AnyRecord>(rec: Partial<T> & { t: RecordType }, existing?: AnyRecord): T {
  const now = Date.now();
  return {
    created_at: existing?.created_at ?? now,
    updated_at: now,
    ...rec,
    id: existing?.id ?? (rec as unknown as AnyRecord).id ?? uid(),
  } as T;
}

let writeQueue: Promise<void> = Promise.resolve();

/** Serialized writes — prevents race conditions / duplicate submissions. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function saveRecord<T extends AnyRecord>(rec: Partial<T> & { t: RecordType }): Promise<T> {
  return enqueue(async () => {
    const existing = state.records.find((r) => r.id === rec.id);
    const full = withTimestamps<T>(rec as any, existing);
    await putRecords([full]);
    emit({
      records: existing
        ? state.records.map((r) => (r.id === full.id ? full : r))
        : [...state.records, full as AnyRecord],
    });
    schedulePush();
    return full;
  });
}

export async function saveMany(recs: (Partial<AnyRecord> & { t: RecordType })[]): Promise<void> {
  return enqueue(async () => {
    const full = recs.map((rec) => {
      const existing = state.records.find((r) => r.id === rec.id);
      return withTimestamps(rec as any, existing);
    });
    await putRecords(full);
    const ids = new Set(full.map((f) => f.id));
    emit({ records: [...state.records.filter((r) => !ids.has(r.id)), ...full as AnyRecord[]] });
    schedulePush();
  });
}

export async function removeRecord(id: string): Promise<void> {
  return enqueue(async () => {
    await deleteRecords([id]);
    await addTombstone(id);
    emit({ records: state.records.filter((r) => r.id !== id) });
    schedulePush();
  });
}

export async function removeMany(ids: string[]): Promise<void> {
  return enqueue(async () => {
    await deleteRecords(ids);
    for (const id of ids) await addTombstone(id);
    const set = new Set(ids);
    emit({ records: state.records.filter((r) => !set.has(r.id)) });
    schedulePush();
  });
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  return enqueue(async () => {
    const next: Settings = {
      ...state.settings,
      ...patch,
      id: 'settings',
      t: 'settings',
      created_at: state.settings.created_at,
      updated_at: Date.now(),
    };
    await putRecords([next]);
    emit({ settings: next });
    schedulePush();
  });
}

export async function replaceAll(records: AnyRecord[], settings: Settings): Promise<void> {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction('records', 'readwrite');
    await tx.store.clear();
    await tx.store.put(settings);
    for (const r of records) await tx.store.put(r);
    await tx.done;
    emit({ records, settings });
    schedulePush();
  });
}

export { uid };
