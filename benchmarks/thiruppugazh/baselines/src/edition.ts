import { createHash } from 'node:crypto';
import pg from 'pg';
import { importSnapshot, type EditionManifest } from '@pg-tamil/importer/source';
import { localeGate, migrate, testDatabase, withClient, type LocaleGateResult } from '@pg-tamil/sql/db';
import type { SearchSystem } from '@pg-tamil/harness/src/run.ts';
import { runA } from './runA.ts';
import { runB } from './runB.ts';
import { buildIndex, runC } from './runC.ts';

export const RUNS = ['A', 'B', 'C', 'D'] as const;
export type RunName = (typeof RUNS)[number];

export const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Imports one parsed edition into a disposable database, builds the requested
 * systems on it, and drops the database afterwards. `server` defaults to DATABASE_URL. Run D reads as the
 * application's reader role. The other runs use their own SQL as the owner, and
 * only D loads the core, so A–C need no built WASM or generated SQL.
 */
export async function withEdition<T>(
  manifest: EditionManifest, names: readonly RunName[],
  fn: (ctx: { systems: SearchSystem[]; url: string; pool: pg.Pool; id: number; locale: LocaleGateResult }) => Promise<T>,
  server?: string,
): Promise<T> {
  const db = await testDatabase(server);
  const pool = new pg.Pool({ connectionString: db.url });
  const reader = new pg.Pool({ connectionString: db.url, options: '-c role=tamil_reader' });
  for (const p of [pool, reader]) p.on('error', () => console.warn('Idle benchmark database connection lost.'));
  try {
    await withClient(db.url, migrate);
    const locale = await withClient(db.url, localeGate);
    if (!locale.pass) throw new Error('Local PostgreSQL locale gate failed');
    let id: number;
    if (names.includes('D')) {
      const { importEditionWithKeys } = await import('@pg-tamil/importer/with-keys');
      id = (await importEditionWithKeys(pool, manifest)).editionId;
    } else {
      const client = await pool.connect();
      try { id = (await importSnapshot(client, manifest)).editionId; } finally { client.release(); }
    }
    if (names.includes('C')) await buildIndex(pool, id);
    await pool.query('ANALYZE');
    const systems = await Promise.all(names.map(async (name): Promise<SearchSystem> => {
      switch (name) {
        case 'A': return runA(pool, id);
        case 'B': return runB(pool, id);
        case 'C': return runC(pool, id);
        case 'D': return (await import('./runD.ts')).runD(reader, id, manifest.code);
      }
    }));
    return await fn({ systems, url: db.url, pool, id, locale });
  } finally {
    try { await Promise.all([pool.end(), reader.end()]); } finally { await db.drop(); }
  }
}
