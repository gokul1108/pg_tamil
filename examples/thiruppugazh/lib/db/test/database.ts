import { fileURLToPath } from 'node:url';
import { migrate, testDatabase, withClient } from '@pg-tamil/sql/db';
import pg from 'pg';

export const sample = fileURLToPath(new URL('../../../../../fixtures/editions/sample', import.meta.url));
export const other = sample + '-other';

// Migrations and teardown require a direct connection. All application queries
// go through PgBouncer in transaction mode, including writes and stats reads.
export async function openDatabase() {
  const db = await testDatabase();
  try {
    await withClient(db.url, migrate);
    const url = new URL(process.env.PGBOUNCER_URL || db.url);
    if (!process.env.PGBOUNCER_URL) url.port = '64317';
    url.pathname = new URL(db.url).pathname;
    const pool = new pg.Pool({ connectionString: url.href, max: 2 });
    return { pool, url: url.href, async close() { await pool.end(); await db.drop(); } };
  } catch (err) {
    await db.drop();
    throw err;
  }
}

/** Makes every write to term_stats fail, as a full disk or a timeout would. */
export async function blockTermStats(pool: pg.Pool) {
  await pool.query(`CREATE FUNCTION no_statistics() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'no statistics'; END $$`);
  await pool.query('CREATE TRIGGER no_statistics BEFORE INSERT ON term_stats EXECUTE FUNCTION no_statistics()');
}

export async function unblockTermStats(pool: pg.Pool) {
  await pool.query('DROP FUNCTION IF EXISTS no_statistics CASCADE');
}
