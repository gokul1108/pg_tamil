import { RULES_VERSION } from '@pg-tamil/wasm';
import { safeId, withTransaction, type Pool } from './client.ts';
import { readSong } from './edit.ts';
import { ensureRulesVersion } from './rules.ts';
import { rebuildTermStats } from './stats.ts';
import { prepareSong, writeDerived } from './write.ts';

interface BackfillOptions {
  batchSize: number;
  hooks?: {
    onPrepared?: (songId: number) => Promise<void>;
    onLocked?: (songId: number) => Promise<void>;
  };
}

/** Each song has its own transaction. Analysis holds no locks, and a stale
 * snapshot is rolled back without changing either the source or its keys. */
export async function backfill(pool: Pool, version: number, opts: BackfillOptions = { batchSize: 200 }) {
  if (version !== RULES_VERSION) throw new Error('UnknownRulesVersion');
  if (!Number.isSafeInteger(opts.batchSize) || opts.batchSize < 1) throw new RangeError('Invalid batchSize');
  await withTransaction(pool, ensureRulesVersion);
  const stale = new Error('Stale snapshot');
  const touched = new Set<number>();
  let written = 0;
  let skippedStale = 0;
  let cursor = 0;
  // Bound the run even while imports continue. New imports write their own keys.
  const limit = await pool.query<{ last: string }>('SELECT coalesce(max(id), 0) AS last FROM songs');
  const last = safeId(limit.rows[0]!.last);
  try {
    while (cursor < last) {
      const { rows } = await pool.query<{ id: string }>(
        'SELECT id FROM songs WHERE id > $1 AND id <= $2 ORDER BY id LIMIT $3',
        [cursor, last, opts.batchSize],
      );
      if (!rows.length) break;
      for (const row of rows) {
        const songId = safeId(row.id);
        cursor = songId;
        const before = await readSong(pool, songId);
        if (!before) { skippedStale++; continue; }
        const editionId = safeId(before.edition_id);
        const prepared = prepareSong(before.lines);
        await opts.hooks?.onPrepared?.(songId);
        try {
          await withTransaction(pool, async c => {
            const locked = await c.query<{ revision: number }>(
              'SELECT revision FROM songs WHERE id=$1 FOR UPDATE', [songId]);
            await opts.hooks?.onLocked?.(songId);
            if (locked.rows[0]?.revision !== before.revision) throw stale;
            await writeDerived(c, songId, prepared, before.revision);
          });
          written++;
          touched.add(editionId);
        } catch (err) {
          if (err !== stale) throw err;
          skippedStale++;
        }
      }
    }
  } finally {
    for (const editionId of touched) await rebuildTermStats(pool, version, editionId);
  }
  return { written, skippedStale };
}
