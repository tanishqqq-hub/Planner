import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AnyRecord, RecordType, Settings } from '../domain/types';
import { DEFAULT_SETTINGS } from '../domain/types';

interface PlannerDB extends DBSchema {
  records: {
    key: string;
    value: AnyRecord | Settings;
    indexes: { 'by-type': RecordType; 'by-date': string };
  };
  meta: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = 'life-planner';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<PlannerDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<PlannerDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PlannerDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, tx) {
        // v1: initial schema
        if (!db.objectStoreNames.contains('records')) {
          const store = db.createObjectStore('records', { keyPath: 'id' });
          store.createIndex('by-type', 't');
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        void oldVersion;
        void tx;
        // Future migrations: switch (oldVersion) { case 1: ... }
      },
    });
  }
  return dbPromise;
}

export async function resetDB(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['records', 'meta'], 'readwrite');
  await tx.objectStore('records').clear();
  await tx.objectStore('meta').clear();
  await tx.done;
}

export async function allRecords(): Promise<AnyRecord[]> {
  const db = await getDB();
  const rows = await db.getAll('records');
  return rows.filter((r) => r && r.t !== 'settings') as AnyRecord[];
}

export async function getSettings(): Promise<Settings | null> {
  const db = await getDB();
  const row = (await db.get('records', 'settings')) as Settings | undefined;
  return row ?? null;
}

export async function putRecords(records: (AnyRecord | Settings)[]): Promise<void> {
  if (!records.length) return;
  const db = await getDB();
  const tx = db.transaction('records', 'readwrite');
  for (const r of records) await tx.store.put(r);
  await tx.done;
}

export async function deleteRecords(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await getDB();
  const tx = db.transaction('records', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function getMeta<T>(key: string): Promise<T | null> {
  const db = await getDB();
  const row = await db.get('meta', key);
  return (row?.value as T) ?? null;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put('meta', { key, value });
}

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function ensureSettings(existing: Settings | null): Settings {
  if (existing) {
    // merge in widget keys added in later releases so saved dashboards get new widgets
    const widgets = [
      ...existing.widgets,
      ...DEFAULT_SETTINGS.widgets.filter((w) => !existing.widgets.includes(w)),
    ];
    return { ...DEFAULT_SETTINGS, ...existing, widgets, t: 'settings' };
  }
  return {
    ...DEFAULT_SETTINGS,
    id: 'settings',
    t: 'settings',
    created_at: Date.now(),
    updated_at: Date.now(),
  };
}
