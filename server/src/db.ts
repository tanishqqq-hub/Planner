import pg from 'pg';

const { Pool } = pg;

let pool: pg.Pool | null = null;

export function dbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function getPool(): pg.Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set.');
    const needsSsl = url.includes('neon.tech') || url.includes('sslmode=require');
    pool = new Pool({
      connectionString: url,
      max: 10,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
  }
  return pool;
}

let schemaReady: Promise<void> | null = null;

/** Idempotent schema creation — runs once per process. */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const c = await getPool().connect();
      try {
        await c.query(`
          CREATE TABLE IF NOT EXISTS users (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            email text NOT NULL UNIQUE,
            password_hash text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
          );
          CREATE TABLE IF NOT EXISTS records (
            user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            id text NOT NULL,
            t text NOT NULL,
            updated_at bigint NOT NULL,
            payload jsonb NOT NULL,
            deleted_at bigint,
            PRIMARY KEY (user_id, id)
          );
          CREATE TABLE IF NOT EXISTS settings (
            user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            payload jsonb NOT NULL,
            updated_at bigint NOT NULL
          );
          CREATE INDEX IF NOT EXISTS records_user_alive ON records (user_id) WHERE deleted_at IS NULL;
        `);
      } finally {
        c.release();
      }
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  await ensureSchema();
  return getPool().query<T>(text, params as never[]);
}

export async function withTransaction<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    try {
      await c.query('ROLLBACK');
    } catch {
      /* connection already broken */
    }
    throw e;
  } finally {
    c.release();
  }
}
