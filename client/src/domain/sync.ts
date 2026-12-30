import type { AnyRecord, Settings } from './types';

export interface Tombstone {
  id: string;
  deleted_at: number;
}

export interface Snapshot {
  records: AnyRecord[];
  deleted: Tombstone[];
  settings: Settings | null;
}

/**
 * Union-merge a local snapshot with a server snapshot.
 * Per record id: newer `updated_at` wins. A tombstone wins only when strictly
 * newer than the record's `updated_at` (an edit at/after deletion resurrects
 * the record). Nothing is dropped — mirrors server/src/merge.ts exactly.
 */
export function mergeSnapshots(local: Snapshot, server: Snapshot): Snapshot {
  const records = new Map<string, AnyRecord>();
  const deleted = new Map<string, number>();

  for (const r of local.records) records.set(r.id, r);
  for (const d of local.deleted) deleted.set(d.id, d.deleted_at);

  const putRecord = (r: AnyRecord) => {
    const cur = records.get(r.id);
    if (!cur || (r.updated_at ?? 0) > (cur.updated_at ?? 0)) records.set(r.id, r);
  };
  const putTomb = (d: Tombstone) => {
    const cur = deleted.get(d.id);
    if (cur === undefined || d.deleted_at > cur) deleted.set(d.id, d.deleted_at);
  };

  for (const r of server.records) putRecord(r);
  for (const d of server.deleted) putTomb(d);

  for (const [id, delAt] of deleted) {
    const r = records.get(id);
    if (!r) continue;
    if ((r.updated_at ?? 0) >= delAt) deleted.delete(id);
    else records.delete(id);
  }

  const settings =
    local.settings && server.settings
      ? (server.settings.updated_at ?? 0) > (local.settings.updated_at ?? 0)
        ? server.settings
        : local.settings
      : (server.settings ?? local.settings);

  return {
    records: [...records.values()],
    deleted: [...deleted].map(([id, deleted_at]) => ({ id, deleted_at })),
    settings,
  };
}
