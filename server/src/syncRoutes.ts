import { Router, type Response, type NextFunction } from 'express';
import { query, withTransaction } from './db.js';
import { mergePayload, type SyncedRecord, type SyncPayload, type Tombstone } from './merge.js';
import { requireAuth, type AuthedRequest } from './authRoutes.js';

export const syncRouter = Router();
syncRouter.use(requireAuth);

interface SqlLike {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
}

async function loadPayload(c: SqlLike, userId: string): Promise<SyncPayload> {
  const alive = await c.query(
    'SELECT payload FROM records WHERE user_id = $1 AND deleted_at IS NULL',
    [userId],
  );
  const dead = await c.query(
    'SELECT id, deleted_at FROM records WHERE user_id = $1 AND deleted_at IS NOT NULL',
    [userId],
  );
  const st = await c.query('SELECT payload FROM settings WHERE user_id = $1', [userId]);
  return {
    records: alive.rows.map((r) => (r as { payload: SyncedRecord }).payload),
    deleted: dead.rows.map((r) => ({ id: (r as Tombstone).id, deleted_at: Number((r as Tombstone).deleted_at) })),
    settings: st.rows.length ? ((st.rows[0] as { payload: Record<string, unknown> }).payload ?? null) : null,
  };
}

function badRecord(i: number): string {
  return `Invalid record at index ${i}.`;
}

function validate(body: unknown): { error: string } | { payload: SyncPayload } {
  if (!body || typeof body !== 'object') return { error: 'Invalid JSON body.' };
  const b = body as Partial<SyncPayload>;
  const recordsIn = Array.isArray(b.records) ? b.records : [];
  const deletedIn = Array.isArray(b.deleted) ? b.deleted : [];
  if (recordsIn.length > 100_000 || deletedIn.length > 100_000) return { error: 'Too many items in one sync.' };

  const records: SyncedRecord[] = [];
  for (let i = 0; i < recordsIn.length; i++) {
    const r = recordsIn[i] as Partial<SyncedRecord>;
    if (
      !r ||
      typeof r.id !== 'string' || r.id.length < 1 || r.id.length > 128 ||
      typeof r.t !== 'string' || r.t.length < 1 || r.t.length > 64 ||
      typeof r.updated_at !== 'number' || !Number.isFinite(r.updated_at) || r.updated_at < 0 || r.updated_at > 1e14
    ) {
      return { error: badRecord(i) };
    }
    records.push(r as SyncedRecord);
  }

  const deleted: Tombstone[] = [];
  for (let i = 0; i < deletedIn.length; i++) {
    const d = deletedIn[i] as Partial<Tombstone>;
    if (
      !d ||
      typeof d.id !== 'string' || d.id.length < 1 || d.id.length > 128 ||
      typeof d.deleted_at !== 'number' || !Number.isFinite(d.deleted_at) || d.deleted_at < 0 || d.deleted_at > 1e14
    ) {
      return { error: `Invalid deletion at index ${i}.` };
    }
    deleted.push({ id: d.id, deleted_at: d.deleted_at });
  }

  let settings: Record<string, unknown> | null = null;
  if (b.settings != null) {
    const s = b.settings as Record<string, unknown>;
    if (typeof s !== 'object' || typeof s.updated_at !== 'number' || !Number.isFinite(s.updated_at)) {
      return { error: 'Invalid settings object.' };
    }
    settings = s;
  }

  return { payload: { records, deleted, settings } };
}

/** GET /api/sync — full snapshot for the signed-in user. */
syncRouter.get('/', async (req: AuthedRequest, res: Response) => {
  try {
    const db: SqlLike = { query: (text, params = []) => query(text, params) };
    const payload = await loadPayload(db, req.auth!.userId);
    res.json(payload);
  } catch (e) {
    console.error('[sync] GET failed:', (e as Error).message);
    res.status(500).json({ error: 'Could not load your data. Try again shortly.' });
  }
});

/** PUT /api/sync — merge a client snapshot (union, newer wins) and store it. */
syncRouter.put('/', async (req: AuthedRequest, res: Response, next: NextFunction) => {
  const v = validate(req.body);
  if ('error' in v) return void res.status(400).json({ error: v.error });

  try {
    const userId = req.auth!.userId;
    const result = await withTransaction(async (c) => {
      const base = await loadPayload(c as unknown as SqlLike, userId);
      const merged = mergePayload(base, v.payload);

      for (const r of merged.records) {
        await c.query(
          `INSERT INTO records (user_id, id, t, updated_at, payload, deleted_at)
           VALUES ($1, $2, $3, $4, $5, NULL)
           ON CONFLICT (user_id, id) DO UPDATE SET
             t = EXCLUDED.t, updated_at = EXCLUDED.updated_at,
             payload = EXCLUDED.payload, deleted_at = NULL
           WHERE records.updated_at <= EXCLUDED.updated_at`,
          [userId, r.id, r.t, Math.round(r.updated_at), JSON.stringify(r)],
        );
      }
      for (const d of merged.deleted) {
        await c.query(
          `INSERT INTO records (user_id, id, t, updated_at, payload, deleted_at)
           VALUES ($1, $2, '', $3, $4, $3)
           ON CONFLICT (user_id, id) DO UPDATE SET
             updated_at = EXCLUDED.updated_at, payload = EXCLUDED.payload,
             deleted_at = EXCLUDED.deleted_at
           WHERE records.updated_at <= EXCLUDED.updated_at`,
          [userId, d.id, Math.round(d.deleted_at), JSON.stringify({ id: d.id })],
        );
      }
      if (merged.settings) {
        const su = Math.round(Number(merged.settings.updated_at) || 0);
        await c.query(
          `INSERT INTO settings (user_id, payload, updated_at) VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
           WHERE settings.updated_at <= EXCLUDED.updated_at`,
          [userId, JSON.stringify(merged.settings), su],
        );
      }
      return merged;
    });

    res.json({ ok: true, records: result.records.length, deleted: result.deleted.length });
  } catch (e) {
    console.error('[sync] PUT failed:', (e as Error).message);
    next(e);
  }
});
