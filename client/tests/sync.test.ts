import { describe, expect, it } from 'vitest';
import { mergeSnapshots, type Snapshot, type Tombstone } from '../src/domain/sync';
import type { AnyRecord, Settings } from '../src/domain/types';

const rec = (id: string, updated_at: number, extra: Record<string, unknown> = {}): AnyRecord =>
  ({ id, t: 'task', updated_at, title: id, ...extra } as unknown as AnyRecord);

const snap = (records: AnyRecord[] = [], deleted: Tombstone[] = [], settings: Settings | null = null): Snapshot => ({
  records,
  deleted,
  settings,
});

describe('mergeSnapshots', () => {
  it('keeps every local record when the server is empty (first-time claim)', () => {
    const local = snap([rec('a', 100), rec('b', 200)]);
    const out = mergeSnapshots(local, snap());
    expect(out.records).toHaveLength(2);
    expect(out.records.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('newer local record wins over an older server copy', () => {
    const out = mergeSnapshots(snap([rec('a', 200, { title: 'local' })]), snap([rec('a', 100, { title: 'server' })]));
    expect(out.records).toHaveLength(1);
    expect((out.records[0] as { title?: string }).title).toBe('local');
  });

  it('newer server record wins over an older local copy', () => {
    const out = mergeSnapshots(snap([rec('a', 100, { title: 'local' })]), snap([rec('a', 300, { title: 'server' })]));
    expect((out.records[0] as { title?: string }).title).toBe('server');
  });

  it('unions records that exist on only one side (no data lost)', () => {
    const out = mergeSnapshots(snap([rec('a', 100)]), snap([rec('b', 150)]));
    expect(out.records.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('never duplicates a record id present on both sides', () => {
    const out = mergeSnapshots(snap([rec('a', 100)]), snap([rec('a', 100)]));
    expect(out.records).toHaveLength(1);
  });

  it('a newer tombstone removes the record and survives', () => {
    const out = mergeSnapshots(snap([rec('a', 100)]), snap([], [{ id: 'a', deleted_at: 200 }]));
    expect(out.records).toHaveLength(0);
    expect(out.deleted).toEqual([{ id: 'a', deleted_at: 200 }]);
  });

  it('a record edited after deletion resurrects and drops the tombstone', () => {
    const out = mergeSnapshots(snap([], [{ id: 'a', deleted_at: 100 }]), snap([rec('a', 300)]));
    expect(out.records).toHaveLength(1);
    expect(out.deleted).toHaveLength(0);
  });

  it('keeps a tombstone for a record the other side never had', () => {
    const out = mergeSnapshots(snap([rec('x', 50)], [{ id: 'ghost', deleted_at: 60 }]), snap());
    expect(out.deleted.map((d) => d.id)).toContain('ghost');
    expect(out.records.map((r) => r.id)).toContain('x');
  });

  it('settings: newer updated_at wins', () => {
    const mk = (updated_at: number, name: string) => ({ id: 'settings', t: 'settings', updated_at, name } as unknown as Settings);
    const out = mergeSnapshots(snap([], [], mk(100, 'local')), snap([], [], mk(200, 'server')));
    expect(out.settings?.name).toBe('server');
    const out2 = mergeSnapshots(snap([], [], mk(300, 'local')), snap([], [], mk(200, 'server')));
    expect(out2.settings?.name).toBe('local');
  });

  it('settings: falls back to whichever side has one', () => {
    const onlyLocal = { id: 'settings', t: 'settings', updated_at: 5, name: 'L' } as unknown as Settings;
    expect(mergeSnapshots(snap([], [], onlyLocal), snap()).settings?.name).toBe('L');
    expect(mergeSnapshots(snap(), snap([], [], onlyLocal)).settings?.name).toBe('L');
  });
});
