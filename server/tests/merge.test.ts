import { describe, expect, it } from 'vitest';
import { mergePayload, type SyncPayload, type SyncedRecord, type Tombstone } from '../src/merge';

const rec = (id: string, updated_at: number, title = id): SyncedRecord => ({ id, t: 'task', updated_at, title });

const payload = (records: SyncedRecord[] = [], deleted: Tombstone[] = [], settings: Record<string, unknown> | null = null): SyncPayload => ({
  records,
  deleted,
  settings,
});

describe('mergePayload (server)', () => {
  it('keeps everything when the server base is empty (claim)', () => {
    const out = mergePayload(payload(), payload([rec('a', 1), rec('b', 2)]));
    expect(out.records).toHaveLength(2);
  });

  it('newer record wins regardless of side', () => {
    const a = mergePayload(payload([rec('a', 10, 'old')]), payload([rec('a', 20, 'new')]));
    expect(a.records[0].title).toBe('new');
    const b = mergePayload(payload([rec('a', 30, 'local')]), payload([rec('a', 20, 'server')]));
    expect(b.records[0].title).toBe('local');
  });

  it('tombstone wins only when strictly newer than the record', () => {
    const dead = mergePayload(payload([rec('a', 100)]), payload([], [{ id: 'a', deleted_at: 200 }]));
    expect(dead.records).toHaveLength(0);
    expect(dead.deleted).toHaveLength(1);

    const alive = mergePayload(payload([], [{ id: 'a', deleted_at: 100 }]), payload([rec('a', 300)]));
    expect(alive.records).toHaveLength(1);
    expect(alive.deleted).toHaveLength(0);
  });

  it('union of disjoint ids with no duplicates', () => {
    const out = mergePayload(payload([rec('a', 1)]), payload([rec('b', 2), rec('a', 1)]));
    expect(out.records.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('settings: newer updated_at wins', () => {
    const out = mergePayload(
      payload([], [], { updated_at: 1, name: 'base' }),
      payload([], [], { updated_at: 2, name: 'incoming' }),
    );
    expect(out.settings?.name).toBe('incoming');
  });
});
