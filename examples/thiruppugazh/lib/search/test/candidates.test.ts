import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { planQuery, rank, type QueryPlan } from '@pg-tamil/wasm';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { openDatabase, other, sample } from '../../db/test/database.ts';
import { analysisValue } from '../../db/write.ts';
import { loadTermStats } from '../../db/stats.ts';
import { fetchCandidates } from '../candidates.ts';

let db: Awaited<ReturnType<typeof openDatabase>>;
let edition: number;
beforeAll(async () => {
  db = await openDatabase();
  edition = (await importEditionWithKeys(db.pool, sample)).editionId;
  await importEditionWithKeys(db.pool, other);
  await db.pool.query(
    `WITH added AS (
       INSERT INTO line_aliases
         (line_id, line_sha256, span_start_byte, span_end_byte, alias_text, provenance, review_state)
       SELECT l.id, encode(sha256(convert_to(l.original_text, 'UTF8')), 'hex'),
              0, 33, 'முத்தை தரு', 'test', 'approved'
       FROM song_lines l JOIN songs s ON s.id=l.song_id WHERE s.song_number='6' AND l.line_no=1
       RETURNING id
     ) INSERT INTO alias_search SELECT id, 1, 'muttYtaru', 'mutaitaru' FROM added`);
}, 60_000);
afterAll(async () => db?.close());

async function plan(query: string) {
  return analysisValue(planQuery(query, 1, await loadTermStats(db.pool, 1, edition)));
}
const fetch = (p: QueryPlan) => fetchCandidates(db.pool, p, 1, edition);

test('A–E use the actual keys, preserve branch order and isolate the edition', async () => {
  const hits = await fetch(await plan('முத்தை தரு'));
  expect(hits.map(c => c.branch)).toEqual(hits.map(c => c.branch).sort());
  for (const branch of ['b', 'c', 'd', 'e']) {
    expect(hits.filter(c => c.branch === branch && c.song_number === '6' && c.line_no === 1)).toHaveLength(1);
  }
  expect(hits.find(c => c.branch === 'e')).toMatchObject({
    line_id: expect.any(Number), song_id: expect.any(Number), skeleton_distance_bp: null, variant_index: null,
    alias: { alias_id: expect.any(Number), matched_by: 'compact', span: { start: 0, end: 33, unit: 'byte' } },
  });
  const literal = (await fetch(await plan('பத்தித் திருநகை'))).filter(c => c.branch === 'a');
  expect(literal).toHaveLength(1);
  expect(literal[0]).toMatchObject({ song_number: '6', line_no: 1, alias: null });
  const across = (await fetch(await plan('முத்தை சரவண'))).filter(c => c.branch === 'd');
  expect(across.map(c => c.line_no)).toEqual([1, 2]);
});

test('branches_work_through_pgbouncer_transaction_mode', async () => {
  const p = await plan('muthai tharu pathi');
  const hits = await fetch(p);
  expect(await fetch(p)).toEqual(hits);
  expect(hits.find(c => c.branch === 'c')).toMatchObject({
    song_number: '6', line_no: 1, variant_index: 0, skeleton_distance_bp: 714,
    keys: { roman_skeleton: 'mutaitarupatitirunakai' },
  });
  expect(analysisValue(rank(p, hits)).results[0]).toMatchObject({
    song_number: '6', line_no: 1, score: 6873, spans: [{ start: 0, end: 19, unit: 'utf16' }],
  });
});

test('like_metacharacters_are_escaped', async () => {
  const p = await plan('முத்தை தரு');
  // Also test raw wildcards at the plan boundary, since tokenization can strip them.
  for (const text of ['mut%u', 'mutt_taru', 'mut\\%']) {
    const changed = { ...p, skeleton_variants: [], compact_patterns: [{ ...p.compact_patterns[0]!, text }] };
    expect((await fetch(changed)).filter(c => ['b', 'e'].includes(c.branch))).toEqual([]);
  }
  expect((await fetch(await plan('ப%_'))).filter(c => c.branch === 'a')).toEqual([]);
});

test('branch_skipping_rules and C15 parameter order', async () => {
  const names = ['a_literal', 'b_compact', 'c_skeleton', 'd_song', 'e_alias'];
  const sql = names.map(n => readFileSync(new URL(`../../../../../sql/candidates/${n}.sql`, import.meta.url), 'utf8'));
  const calls = vi.spyOn(db.pool, 'query');
  async function executed(p: QueryPlan) {
    calls.mockClear();
    await fetch(p);
    return calls.mock.calls.map(([statement, args]) => [sql.indexOf(statement as string), args]);
  }
  try {
    const p = await plan('muthai தரு');
    const mixed = await executed(p);
    // C8 projects தரு to taru for B, while E must ignore compact aliases.
    expect(mixed).toEqual([
      [1, [['%taru%'], 1, edition]],
      [2, [['mutaitaru', 'mutetaru'], 1, edition]],
      [3, [[null, '%taru%'], 1, edition, ['%mutai%', '%taru%']]],
      [4, [[], 1, edition, ['%mutaitaru%', '%mutetaru%']]],
    ]);
    const short = await executed(await plan('க'));
    expect(short.map(x => x[0])).toEqual([0, 4]);
    expect((await executed({ ...p, fuzzy_enabled: false })).map(x => x[0])).toEqual([1, 4]);
    expect((await executed({ ...p, skeleton_variants: [] })).map(x => x[0])).toEqual([1, 3, 4]);
  } finally { calls.mockRestore(); }
});

test('applicable queries are dispatched before any one completes', async () => {
  const p = await plan('முத்தை தரு');
  const pending = Promise.withResolvers<{ rows: never[]; rowCount: number }>();
  const query = vi.fn(() => pending.promise);
  const result = fetchCandidates({ query }, p, 1, edition);
  expect(query).toHaveBeenCalledTimes(5);
  pending.resolve({ rows: [], rowCount: 0 });
  expect(await result).toEqual([]);
});

test('boundary search retains direct and folded hits past 50 unrelated trigram pairs', async () => {
  const texts = [...Array.from({ length: 55 }, () => ['murupuli', 'maleta']).flat(),
    'muruka', 'leta', 'muruke', 'eeta'];
  const { rows } = await db.pool.query<{ line_id: string }>(
    `WITH inserted AS (
       INSERT INTO song_lines (song_id, line_no, original_text)
       SELECT s.id, t.i + 100, t.word FROM songs s
       CROSS JOIN unnest($2::text[]) WITH ORDINALITY t(word,i)
       WHERE s.edition_id=$1 AND s.song_number='6' ORDER BY t.i
       RETURNING id, original_text
     ) INSERT INTO line_search
         (line_id,rules_version,source_revision,normalized,compact_ascii,roman_key,roman_skeleton)
       SELECT id,1,1,original_text,'',original_text,replace(original_text,'ee','i') FROM inserted RETURNING line_id`,
    [edition, texts]);
  try {
    for (const [query, expected] of [['murukaleta', [211, 212]], ['murukieta', [213, 214]]] as const) {
      const p = analysisValue(planQuery(query, 1, { song_count: 0, terms: [] }));
      const hits = (await fetch(p)).filter(c => c.branch === 'd');
      expect(hits.length).toBeLessThanOrEqual(100);
      expect(analysisValue(rank(p, hits)).songs[0]?.supporting_line_nos).toEqual(expected);
    }
  } finally {
    await db.pool.query('DELETE FROM song_lines WHERE id = ANY($1::bigint[])', [rows.map(r => r.line_id)]);
  }
});

test('opening prefix recovery stays capped and can be disabled for the G3 KNN gate', async () => {
  const p = await plan('maaththi');
  const queries = vi.spyOn(db.pool, 'query');
  try {
    const before = await fetchCandidates(db.pool, p, 1, edition, { openingPrefixes: false });
    expect(queries.mock.calls.some(([sql]) => String(sql).includes('starts_with'))).toBe(false);
    const hits = await fetch(p);
    expect(queries.mock.calls.some(([sql]) => String(sql).includes('starts_with'))).toBe(true);
    expect(hits).toEqual(before);
    expect(hits.filter(c => c.branch === 'c')).toHaveLength(new Set(hits.filter(c => c.branch === 'c').map(c => c.line_id)).size);
  } finally { queries.mockRestore(); }
});

test('parallel KNN returns single-statement order, distances and original variant indexes', async () => {
  const p = await plan('muthai tharu pathi');
  const keys = ['zzzzzz', 'abcabc', 'taru', 'mutaitarupati', 'taru', 'pati', 'tirunakai'];
  const variants = keys.map(text => ({ ...p.skeleton_variants[0]!, text }));
  const statement = readFileSync(new URL('../../../../../sql/candidates/c_skeleton.sql', import.meta.url), 'utf8');
  for (const n of [4, 5, 7]) {
    const { rows } = await db.pool.query(statement, [keys.slice(0, n), 1, edition]);
    const hits = (await fetch({ ...p, skeleton_variants: variants.slice(0, n) })).filter(c => c.branch === 'c');
    expect(hits.map(h => [h.line_id, h.variant_index, h.skeleton_distance_bp])).toEqual(
      rows.map(r => [Number(r.line_id), r.variant_index, r.skeleton_distance_bp]));
  }
});

test('repeating one fragment on two lines neither supplies nor excludes another fragment', async () => {
  const { rows } = await db.pool.query<{ line_id: string }>(
    `WITH added AS (
       INSERT INTO song_lines (song_id, line_no, original_text)
       SELECT s.id, t.i + 300, t.word FROM songs s
       CROSS JOIN unnest($2::text[]) WITH ORDINALITY t(word,i)
       WHERE s.edition_id=$1 AND s.song_number='6'
       RETURNING id, original_text
     ) INSERT INTO line_search
         (line_id,rules_version,source_revision,normalized,compact_ascii,roman_key,roman_skeleton)
       SELECT id,1,1,original_text,'',original_text,original_text FROM added RETURNING line_id`,
    [edition, ['malarkal', 'malarkal', 'nilavu']]);
  try {
    const lines = async (q: string) => (await fetch(await plan(q)))
      .filter(c => c.branch === 'd' && c.line_no > 300).map(c => c.line_no);
    expect(await lines('malarkal nilavu')).toEqual([301, 302, 303]);
    expect(await lines('malarkal zzzzz')).toEqual([]);
  } finally {
    await db.pool.query('DELETE FROM song_lines WHERE id = ANY($1::bigint[])', [rows.map(r => r.line_id)]);
  }
});
