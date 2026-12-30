/**
 * Cloud sync orchestration — local IndexedDB stays the fast source of truth;
 * a debounced push mirrors state to the server, and `initialSync` merges the
 * server snapshot in on sign-in (claiming any pre-account local data).
 */
import { getMeta, setMeta } from './idb';
import { getState, replaceAll } from './store';
import { mergeSnapshots, type Snapshot, type Tombstone } from '../domain/sync';

let enabled = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let pushing = false;
let failures = 0;

export function setSyncEnabled(v: boolean): void {
  enabled = v;
  if (v) schedulePush();
}

export function isSyncEnabled(): boolean {
  return enabled;
}

/** Queue a push after a local write (no-op when signed out). */
export function schedulePush(): void {
  if (!enabled) return;
  dirty = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void pushNow(), 2000);
}

async function readTombstones(): Promise<Tombstone[]> {
  return (await getMeta<Tombstone[]>('tombstones')) ?? [];
}

async function writeTombstones(list: Tombstone[]): Promise<void> {
  await setMeta('tombstones', list);
}

/** Record a local deletion so it propagates to other devices. */
export async function addTombstone(id: string): Promise<void> {
  const list = await readTombstones();
  if (!list.some((t) => t.id === id)) {
    list.push({ id, deleted_at: Date.now() });
    await writeTombstones(list);
  }
}

async function putSync(payload: Snapshot, keepalive = false): Promise<boolean> {
  const res = await fetch('/api/sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: keepalive || undefined,
  });
  return res.ok;
}

/** Push the full local snapshot. Returns true when the server accepted it. */
export async function pushNow(): Promise<boolean> {
  if (pushing) return false;
  pushing = true;
  try {
    const tombstones = await readTombstones();
    const { records, settings } = getState();
    const sentIds = new Map(tombstones.map((t) => [t.id, t.deleted_at]));
    const ok = await putSync({ records, deleted: tombstones, settings });
    if (!ok) throw new Error('sync rejected');
    dirty = false;
    failures = 0;
    // drop tombstones the server acknowledged (unless re-deleted meanwhile)
    const remaining = (await readTombstones()).filter((t) => sentIds.get(t.id) !== t.deleted_at);
    await writeTombstones(remaining);
    if (dirty && enabled) schedulePush();
    return true;
  } catch {
    dirty = true;
    failures += 1;
    if (enabled) {
      const delay = Math.min(60_000, 2000 * 2 ** Math.min(failures, 5));
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void pushNow(), delay);
    }
    return false;
  } finally {
    pushing = false;
  }
}

/**
 * Run after sign-in/sign-up: fetch the server snapshot, union-merge with the
 * local device (never drops local data), write the result locally, then push
 * the union back. Returns what happened for the UI:
 *  - 'claim' — server was empty and this device had data (first-time backup)
 *  - 'merge' — combined data from both sides / loaded server data
 *  - 'empty' — brand new account with no data anywhere
 */
export async function initialSync(): Promise<'claim' | 'merge' | 'empty'> {
  // never merge against an unloaded store — that would wipe local data
  const deadline = Date.now() + 5000;
  while (!getState().ready && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!getState().ready) throw new Error('Local storage is still loading — try again.');

  const res = await fetch('/api/sync');
  if (res.status === 401) throw new Error('Your session expired. Sign in again.');
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || 'Could not reach the sync server.');
  }
  const server = (await res.json()) as Snapshot;
  const hadLocal = getState().records.length > 0;
  const serverEmpty = server.records.length === 0 && server.deleted.length === 0 && !server.settings;

  const local: Snapshot = {
    records: getState().records,
    deleted: await readTombstones(),
    settings: getState().settings,
  };
  const merged = mergeSnapshots(local, server);

  await replaceAll(merged.records, merged.settings ?? getState().settings);
  const ok = await pushNow();
  setSyncEnabled(true);
  if (!ok) schedulePush();

  if (serverEmpty && hadLocal) return 'claim';
  return hadLocal || server.records.length > 0 ? 'merge' : 'empty';
}

/** Best-effort push while the tab is hidden/closing. */
async function flushOnHide(): Promise<void> {
  if (!enabled || !dirty) return;
  try {
    const tombstones = await readTombstones();
    const { records, settings } = getState();
    await putSync({ records, deleted: tombstones, settings }, true);
  } catch {
    /* page may be gone — next visit retries */
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushOnHide();
  });
  window.addEventListener('pagehide', () => void flushOnHide());
}
