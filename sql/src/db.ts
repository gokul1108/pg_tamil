// Database helpers: migration runner, per-test-file throwaway databases and the locale gate.
// Connection strings come from the environment only and are never logged.
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));
const LOCALE_GATE_SQL = fileURLToPath(new URL('../checks/locale_gate.sql', import.meta.url));

/** The local Docker database (a throwaway credential, see docker/compose.yml). Used only when DATABASE_URL is unset. */
const LOCAL_DATABASE_URL = 'postgres://pgtamil:pgtamil@localhost:54317/pgtamil';

/** SQLSTATEs raised when two sessions race on cluster-wide catalogs (roles, role settings). Safe to retry. */
const RETRYABLE = new Set(['23505', '42710', '40001', '40P01']);

function isRetryable(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && RETRYABLE.has(code)) return true;
  return code === 'XX000' && /tuple concurrently (updated|deleted)/.test(err.message);
}

async function inTransaction<T>(client: pg.ClientBase, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await client.query('BEGIN');
    try {
      const out = await fn();
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK');
      if (attempt >= 5 || !isRetryable(err)) throw err;
      await new Promise((r) => setTimeout(r, 50 * attempt + Math.floor(Math.random() * 50)));
    }
  }
}

/** Migration file names in apply order. */
export async function migrationFiles(): Promise<string[]> {
  return (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
}

/**
 * Applies every pending file in sql/migrations, each in its own transaction, and records it in
 * schema_migrations. Idempotent. Returns the names applied by this call.
 * Run it over a direct connection (not the pooler) as the database owner.
 */
export async function migrate(client: pg.ClientBase): Promise<string[]> {
  await inTransaction(client, () =>
    client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    ),
  );
  const applied: string[] = [];
  for (const name of await migrationFiles()) {
    const sql = await readFile(MIGRATIONS_DIR + name, 'utf8');
    const ran = await inTransaction(client, async () => {
      // A table lock, so concurrent runners on the same database apply each file once.
      await client.query('LOCK TABLE schema_migrations IN SHARE ROW EXCLUSIVE MODE');
      const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (done.rowCount) return false;
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      return true;
    });
    if (ran) applied.push(name);
  }
  return applied;
}

/** Opens a client on `url`, runs `fn`, and always closes the client. */
export async function withClient<T>(url: string, fn: (client: pg.ClientBase) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** The server URL for tests: DATABASE_URL, or the local Docker database when unset. */
export function serverUrl(): string {
  return process.env.DATABASE_URL || LOCAL_DATABASE_URL;
}

/**
 * Creates an empty UTF-8 database on `base` (the DATABASE_URL server by default), named uniquely so parallel test files
 * and worktrees never collide. `drop()` removes it.
 */
export async function testDatabase(base = serverUrl()): Promise<{ url: string; drop(): Promise<void> }> {
  const name = `pgtamil_test_${process.pid}_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
  } finally {
    await admin.end();
  }
  const url = new URL(base);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    async drop() {
      const c = new pg.Client({ connectionString: base });
      await c.connect();
      try {
        await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await c.end();
      }
    },
  };
}

/** show_trgm('muttait taru'): byte-wise trigrams that must be identical on every target (plan §4). */
export const ASCII_TRGM_EXPECTED: readonly string[] = [
  '  m', '  t', ' mu', ' ta', 'ait', 'aru', 'it ', 'mut', 'ru ', 'tai', 'tar', 'tta', 'utt',
];

export interface LocaleGateResult {
  datcollate: string;
  datctype: string;
  datlocprovider: string;
  ascii_trgm: string[];
  tamil_trgm: string[];
  pass: boolean;
}

/**
 * Runs sql/checks/locale_gate.sql. Passes when the database is UTF-8 and the ASCII trigrams match
 * ASCII_TRGM_EXPECTED exactly. The Tamil trigrams are reported, never gated: they vary by ctype.
 */
export async function localeGate(client: pg.ClientBase): Promise<LocaleGateResult> {
  const sql = await readFile(LOCALE_GATE_SQL, 'utf8');
  const { rows } = await client.query<{
    datcollate: string;
    datctype: string;
    datlocprovider: string;
    encoding: string;
    ascii_trgm: string[];
    tamil_trgm: string[];
  }>(sql);
  const row = rows[0];
  if (!row) throw new Error('locale gate: current database not found in pg_database');
  const pass =
    row.encoding === 'UTF8' &&
    row.ascii_trgm.length === ASCII_TRGM_EXPECTED.length &&
    row.ascii_trgm.every((t, i) => t === ASCII_TRGM_EXPECTED[i]);
  return {
    datcollate: row.datcollate,
    datctype: row.datctype,
    datlocprovider: row.datlocprovider,
    ascii_trgm: row.ascii_trgm,
    tamil_trgm: row.tamil_trgm,
    pass,
  };
}
