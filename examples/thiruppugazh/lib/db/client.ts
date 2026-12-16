import { Pool as NeonPool } from '@neondatabase/serverless';
import pg from 'pg';

// Both drivers implement this subset. Their full client types differ in
// connection metadata and stream support, which the application never uses.
interface Queryable {
  query<Row extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string, values?: unknown[],
  ): Promise<Pick<pg.QueryResult<Row>, 'rows' | 'rowCount'>>;
}

export interface PoolClient extends Queryable {
  release(discard?: boolean): void;
}

export interface Pool extends Queryable {
  connect(): Promise<PoolClient>;
  end(): Promise<void>;
  readonly ending: boolean;
  readonly ended: boolean;
}

type Role = 'reader' | 'writer';
const pools = new Map<Role, Pool>();

/** One lazily created pool per role. The two credentials are never interchangeable. */
export function getPool(role: Role): Pool {
  const key = role === 'reader' ? 'DATABASE_URL_READER' : 'DATABASE_URL_WRITER';
  const connectionString = process.env[key];
  if (!connectionString) throw new Error(`Missing ${key}`);
  const current = pools.get(role);
  if (current && !current.ended && !current.ending) return current;
  const Driver = process.env.DATABASE_DRIVER === 'neon' ? NeonPool : pg.Pool;
  const pool = new Driver({ connectionString });
  // Both drivers discard the idle client before emitting this event. Avoid
  // an unhandled error and keep connection details out of server logs.
  pool.on('error', () => console.warn(`Idle ${role} database connection lost.`));
  pools.set(role, pool);
  return pool;
}

export async function withTransaction<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  let discard = false;
  try {
    await c.query('BEGIN');
    const value = await fn(c);
    await c.query('COMMIT');
    return value;
  } catch (err) {
    try {
      await c.query('ROLLBACK');
    } catch {
      // Never put a connection with unknown transaction state back into the pool.
      discard = true;
    }
    throw err;
  } finally {
    c.release(discard);
  }
}

/** pg returns bigint as a string. Reject loss of precision before crossing C18. */
export function safeId(value: string | number): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id)) throw new RangeError('Unsafe database ID');
  return id;
}
