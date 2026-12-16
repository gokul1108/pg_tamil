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
