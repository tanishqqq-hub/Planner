/**
 * Pure sync merge logic — shared contract between client and server.
 * Rules (per record id): newer `updated_at` wins; a tombstone wins only when
 * strictly newer than the record's `updated_at` (an edit at/after deletion
 * resurrects the record). Never drops data — output is a union.
 */

export interface SyncedRecord {
  id: string;
  t: string;
  updated_at: number;
  [k: string]: unknown;
}

export interface Tombstone {
  id: string;
  deleted_at: number;
}

export interface SyncPayload {
  records: SyncedRecord[];
  deleted: Tombstone[];
  settings: Record<string, unknown> | null;
}

function isRecordNewer(a: SyncedRecord, b: SyncedRecord): boolean {
  return a.updated_at > b.updated_at;
}

export function mergePayload(base: SyncPayload, incoming: SyncPayload): SyncPayload {
  const records = new Map<string, SyncedRecord>();
  const deleted = new Map<string, number>();

  for (const r of base.records) records.set(r.id, r);
  for (const d of base.deleted) deleted.set(d.id, d.deleted_at);

  const putRecord = (r: SyncedRecord) => {
    const cur = records.get(r.id);
    if (!cur || isRecordNewer(r, cur)) records.set(r.id, r);
  };
  const putTomb = (d: Tombstone) => {
    const cur = deleted.get(d.id);
    if (cur === undefined || d.deleted_at > cur) deleted.set(d.id, d.deleted_at);
  };

  for (const r of incoming.records) putRecord(r);
  for (const d of incoming.deleted) putTomb(d);

  // resolve record vs tombstone
  for (const [id, delAt] of deleted) {
    const r = records.get(id);
    if (!r) continue;
    if (r.updated_at >= delAt) deleted.delete(id);
    else records.delete(id);
  }

  const settings =
    base.settings && incoming.settings
      ? Number(incoming.settings.updated_at ?? 0) > Number(base.settings.updated_at ?? 0)
        ? incoming.settings
        : base.settings
      : (incoming.settings ?? base.settings);

  return {
    records: [...records.values()],
    deleted: [...deleted].map(([id, deleted_at]) => ({ id, deleted_at })),
    settings,
  };
}
