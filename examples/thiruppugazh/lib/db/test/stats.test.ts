import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { invalidateTermStats, loadTermStats, rebuildTermStats } from '../stats.ts';
import { openDatabase, other, sample } from './database.ts';

let db: Awaited<ReturnType<typeof openDatabase>>;
let id: number;
beforeAll(async () => {
  db = await openDatabase();
  id = (await importEditionWithKeys(db.pool, sample)).editionId;
}, 60_000);
afterAll(async () => db?.close());

test('document frequencies, normalized term skeletons and counts are edition-specific', async () => {
  const second = (await importEditionWithKeys(db.pool, other)).editionId;
  const stats = await loadTermStats(db.pool, 1, id);
  expect(stats.song_count).toBe(5);
  expect(new Map(stats.terms).get('பெருமாளே')).toBe(5);
  expect(new Map(stats.terms).get('பள்ளி')).toBe(1);
  const { rows } = await db.pool.query(
    'SELECT term_skeleton FROM term_stats WHERE edition_id=$1 AND term=$2', [id, 'பள்ளி']);
  expect(rows).toEqual([{ term_skeleton: 'pali' }]);
  const otherStats = await loadTermStats(db.pool, 1, second);
  expect(otherStats.song_count).toBe(1);
  expect(new Map(otherStats.terms).has('பெருமாளே')).toBe(false);
  expect(await loadTermStats(db.pool, 2, id)).toEqual({ song_count: 0, terms: [] });
});

test('cached statistics expire after 60 seconds and rebuild invalidates immediately', async () => {
  invalidateTermStats(id);
  const clock = vi.spyOn(Date, 'now');
  const now = Date.now();
  const count = async () => new Map((await loadTermStats(db.pool, 1, id)).terms).get('பெருமாளே');
  try {
    clock.mockReturnValue(now);
    expect(await count()).toBe(5);
    await db.pool.query('UPDATE term_stats SET song_count=3 WHERE edition_id=$1 AND term=$2', [id, 'பெருமாளே']);
    clock.mockReturnValue(now + 59_999);
    expect(await count()).toBe(5);
    clock.mockReturnValue(now + 60_000);
    expect(await count()).toBe(3);
    await db.pool.query(`UPDATE song_search SET terms=array_remove(terms, $1)
      WHERE song_id IN (SELECT id FROM songs WHERE edition_id=$2 AND song_number='S3')`, ['பெருமாளே', id]);
    await Promise.all([rebuildTermStats(db.pool, 1, id), rebuildTermStats(db.pool, 1, id)]);
    expect(await count()).toBe(4);
    expect(await loadTermStats(db.pool, 1, id)).toMatchObject({ song_count: 5 });
  } finally { clock.mockRestore(); }
});

test('query-scoped stats preserve collision maxima, absent terms and empty editions', async () => {
  const { loadQueryStats } = await import('../stats.ts');
  const { planQuery } = await import('@pg-tamil/wasm');
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO term_stats (edition_id,rules_version,term,term_skeleton,song_count)
      VALUES ($1,1,'palli','pali',3), ($1,1,'pali','pali',5)`, [id]);
    const scoped = await loadQueryStats(client, 1, id, ['pali', 'pali', 'zzzz']);
    expect(new Map(scoped.terms)).toEqual(new Map([['பல்லி', 1], ['பள்ளி', 1], ['palli', 3], ['pali', 5]]));
    const all = await client.query('SELECT term, song_count FROM term_stats WHERE edition_id=$1 AND rules_version=1', [id]);
    const full = { song_count: 5, terms: all.rows.map(r => [r.term, r.song_count] as [string, number]) };
    expect(planQuery('palli zzzz', 1, scoped)).toEqual(planQuery('palli zzzz', 1, full));
    expect(await loadQueryStats(client, 2, id, ['pali'])).toEqual({ song_count: 0, terms: [] });
    expect(await loadQueryStats(client, 1, id, ['zzzz'])).toEqual({ song_count: 5, terms: [] });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
