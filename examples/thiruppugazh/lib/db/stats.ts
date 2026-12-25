import { prepareTermStats, lineKeys, RULES_VERSION, type TermStats } from '../core.ts';
import { withTransaction, type Pool, type PoolClient } from './client.ts';
import { analysisValue } from './write.ts';

type Entry = { expires: number; stats: Promise<TermStats> };
const cache = new Map<number, Map<number, Entry>>();

export function invalidateTermStats(editionId: number): void {
  cache.delete(editionId);
}

async function readStats(pool: Pool, version: number, editionId: number): Promise<TermStats> {
  // A single snapshot for N and df, even if a rebuild commits during the read.
  const { rows } = await pool.query<{ n: number; term: string | null; df: number }>(
    `SELECT c.song_count AS n, t.term, t.song_count AS df
     FROM corpus_stats c LEFT JOIN term_stats t USING (edition_id, rules_version)
     WHERE c.rules_version=$1 AND c.edition_id=$2 ORDER BY t.term COLLATE "C"`,
    [version, editionId],
  );
  const terms: TermStats['terms'] = [];
  for (const row of rows) if (row.term !== null) terms.push([row.term, row.df]);
  return analysisValue(prepareTermStats({ song_count: rows[0]?.n ?? 0, terms }));
}

export async function loadTermStats(pool: Pool, version: number, editionId: number): Promise<TermStats> {
  const now = Date.now();
  let versions = cache.get(editionId);
  if (!versions) cache.set(editionId, versions = new Map());
  const hit = versions.get(version);
  if (hit && hit.expires > now) return hit.stats;
  // Cache the pending read. Invalidating during a read detaches its map, so
  // its completion cannot repopulate the cache after a concurrent write.
  const entry = { expires: now + 60_000, stats: readStats(pool, version, editionId) };
  versions.set(version, entry);
  try {
    return await entry.stats;
  } catch (err) {
    if (versions.get(version) === entry) versions.delete(version);
    throw err;
  }
}

/** Recompute the statistics of one edition inside the caller's transaction, after
 * its song rows are locked and written. The caller invalidates the cache after
 * the commit. */
export async function writeTermStats(c: PoolClient, version: number, editionId: number): Promise<void> {
  if (version !== RULES_VERSION) throw new Error('UnknownRulesVersion');
  const scope = [version, editionId];
  // Serialize rebuilds of this edition/version before taking the source
  // snapshot. Readers see the old committed set until the replacement commits.
  await c.query(
    `INSERT INTO corpus_stats (rules_version, edition_id, song_count) VALUES ($1, $2, 0)
     ON CONFLICT (rules_version, edition_id) DO UPDATE SET rebuilt_at=now()`, scope);
  const { rows } = await c.query<{ n: number; term: string | null; df: number }>(
    `WITH docs AS (
       SELECT ss.terms FROM song_search ss JOIN songs s ON s.id=ss.song_id
       WHERE ss.rules_version=$1 AND s.edition_id=$2 AND ss.source_revision=s.revision
     ), frequencies AS (
       SELECT term, count(*)::int AS df FROM docs CROSS JOIN LATERAL unnest(terms) AS term GROUP BY term
     )
     SELECT totals.n, f.term, f.df FROM (SELECT count(*)::int AS n FROM docs) totals
     LEFT JOIN frequencies f ON true`, scope);
  const terms = rows.flatMap(({ term, df }) => term === null ? [] : [{
    term, df, skeleton: analysisValue(lineKeys(term, version)).roman_skeleton,
  }]);
  await c.query('DELETE FROM term_stats WHERE rules_version=$1 AND edition_id=$2', scope);
  await c.query(
    `INSERT INTO term_stats (rules_version, edition_id, term, term_skeleton, song_count)
     SELECT $1, $2, term, skeleton, df
     FROM jsonb_to_recordset($3::jsonb) AS f(term text, skeleton text, df int)`,
    [...scope, JSON.stringify(terms)],
  );
  await c.query(
    'UPDATE corpus_stats SET song_count=$3, rebuilt_at=now() WHERE rules_version=$1 AND edition_id=$2',
    [...scope, rows[0]!.n],
  );
}

export async function rebuildTermStats(pool: Pool, version: number, editionId: number): Promise<void> {
  await withTransaction(pool, c => writeTermStats(c, version, editionId));
  invalidateTermStats(editionId);
}

/** C8 weights depend only on literal fragment skeletons. Return the original
 * terms, including all collisions, so Rust still computes the maximum df. */
export async function loadQueryStats(
  pool: Pick<Pool, 'query'>, version: number, editionId: number, skeletons: string[],
): Promise<TermStats> {
  const { rows } = await pool.query<{ n: number; term: string | null; df: number }>(
    `SELECT c.song_count AS n, t.term, t.song_count AS df
     FROM corpus_stats c LEFT JOIN term_stats t
       ON t.edition_id=c.edition_id AND t.rules_version=c.rules_version
       AND t.term_skeleton=ANY($3::text[])
     WHERE c.rules_version=$1 AND c.edition_id=$2`,
    [version, editionId, [...new Set(skeletons)]],
  );
  const terms: TermStats['terms'] = [];
  for (const row of rows) if (row.term !== null) terms.push([row.term, row.df]);
  return { song_count: rows[0]?.n ?? 0, terms };
}
