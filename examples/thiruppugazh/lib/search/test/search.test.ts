import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { BUNDLE_SHA256, type JsonSpan } from '@pg-tamil/wasm';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { getPool } from '../../db/client.ts';
import { openDatabase, other, sample } from '../../db/test/database.ts';
import { search, searchDetailed } from '../search.ts';

type Key = { song_number: string; line_no: number };
interface Case {
  query: string;
  edition: string;
  expect_first?: Key;
  expect_top_k?: { k: number; contains: Key[] };
  expect_status?: string;
  expect_no_results?: boolean;
  expect_song?: { song_number: string; match_kind: string; supporting_lines: number[] };
  expected_spans?: JsonSpan[];
}
const cases: Case[] = readFileSync(new URL('../../../../../fixtures/search/plan-table.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map(line => JSON.parse(line));
const edition = 'pilot-edition';
let db: Awaited<ReturnType<typeof openDatabase>>;
beforeAll(async () => {
  db = await openDatabase();
  await importEditionWithKeys(db.pool, sample);
  await importEditionWithKeys(db.pool, other);
  vi.stubEnv('DATABASE_DRIVER', 'pg');
  vi.stubEnv('DATABASE_URL_READER', db.url);
  vi.stubEnv('EDITION_REVISIONS', JSON.stringify({
    [edition]: '2026-12-01', 'other-edition': '2026-12-01', missing: 'wrong-revision',
  }));
}, 60_000);
afterAll(async () => {
  await getPool('reader').end();
  vi.unstubAllEnvs();
  await db?.close();
});

test.each(cases)('plan table – $query', async c => {
  const r = await search(c.query, { edition: c.edition });
  expect(r).toMatchObject({ query: c.query, rules_version: 1, bundle_sha256: BUNDLE_SHA256, status: c.expect_status ?? 'ok' });
  if (c.expect_first) expect(r.results[0]).toMatchObject(c.expect_first);
  if (c.expected_spans) expect(r.results[0]).toMatchObject({
    spans: c.expected_spans, matched_text: 'முத்தைத்தரு பத்தித்', rank_tier: 'approximate',
  });
  if (c.expect_no_results || r.status === 'no_confident_match') expect(r.results).toEqual([]);
  if (c.expect_song) {
    const { supporting_lines, ...song } = c.expect_song;
    expect(r.songs[0]).toMatchObject({ ...song, supporting_line_nos: supporting_lines });
  }
  if (c.expect_top_k) {
    for (const key of c.expect_top_k.contains) {
      expect(r.results.slice(0, c.expect_top_k.k)).toContainEqual(expect.objectContaining(key));
    }
  }
  for (const hit of [...r.results, ...r.suggestions]) {
    expect(hit.edition_code).toBe(c.edition);
    expect(hit.matched_text).toBe(hit.spans.map(s => hit.original_line.slice(s.start,s.end)).join(' … '));
    expect(hit).not.toHaveProperty('song_id');
    expect(hit).not.toHaveProperty('tier');
  }
  for (const song of r.songs) expect(song).not.toHaveProperty('song_id');
});

test('mixed_script_query_finds_opening_line', async () => {
  const result = await searchDetailed('muthai தரு', { edition });
  const key = { song_number: '6', line_no: 1 };
  expect(result.candidates).toContainEqual(key);
  expect(result.response.results.slice(0, 5)).toContainEqual(expect.objectContaining({ ...key, rank_tier: 'approximate' }));
  expect(result.response).not.toHaveProperty('candidates');
});

test('unknown edition throws UnknownEdition', async () => {
  for (const code of ['unknown', 'missing', 'constructor']) {
    await expect(search('க', { edition: code })).rejects.toThrow('UnknownEdition');
  }
});

test('other-edition results never leak into pilot-edition search', async () => {
  const query = 'முத்தைத்தரு பத்தித் திருநகை';
  const r = await search(query, { edition });
  const { rows } = await db.pool.query(
    `SELECT l.id FROM song_lines l JOIN songs s ON s.id=l.song_id JOIN editions e ON e.id=s.edition_id
     WHERE e.code=$1 AND l.original_text=$2`, [edition, query]);
  expect(r.results.map(x => x.line_id)).toEqual([Number(rows[0].id)]);
});

test('an aborted request stops before querying', async () => {
  const error = new Error('cancelled');
  await expect(search('க', { edition, signal: AbortSignal.abort(error) })).rejects.toBe(error);
});

test('a joined query can cross a lyric boundary and returns both source lines', async () => {
  for (const q of ['திருநகைஅத்திக்கிறை', 'thirunagaiathikkirai']) {
    const { songs } = await search(q, { edition });
    expect(songs[0]).toMatchObject({ song_number: '6', match_kind: 'cross_line', supporting_line_nos: [1, 2] });
  }
});
