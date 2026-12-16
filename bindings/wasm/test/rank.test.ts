import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { rank, planQuery, type Candidate, type QueryPlanInput } from '../ts/index.ts';

function fixture(id: string): { plan: QueryPlanInput; candidates: Candidate[] } {
  const lines = readFileSync(new URL('../../../fixtures/ranking/v1.jsonl', import.meta.url), 'utf8');
  return JSON.parse(lines.split('\n').find(line => line.includes(`"${id}"`))!);
}

test('native and UTF-16 plans produce the same opening highlight and score', () => {
  const { plan, candidates } = fixture('rank-007');
  const result = rank(plan, candidates);
  expect(result).toMatchObject({ ok: true, value: {
    results: [{ score: 6873, spans: [{ start: 0, end: 19, unit: 'utf16' }] }],
  } });
  const query = planQuery(plan.original, 1, { song_count: 0, terms: [] });
  expect(query.ok && rank(query.value, candidates)).toEqual(result);
});

test('invalid_alias_span_ignored', () => {
  const { plan, candidates } = fixture('rank-037');
  const invalid = candidates[0]!;
  invalid.original_text = '🌿தமிழ்';
  invalid.alias!.span = { start: 1, end: 5, unit: 'utf16' };
  expect(rank(plan, candidates)).toEqual({ ok: true, value: {
    status: 'no_confident_match', results: [], suggestions: [], songs: [],
  } });
});

test('UTF-16 alias endpoints index the candidate text, including supplementary scalars', () => {
  const { plan, candidates } = fixture('rank-006');
  const alias = candidates[0]!;
  alias.original_text = '🌿தமிழ்';
  alias.alias!.span = { start: 2, end: 7, unit: 'utf16' };
  expect(rank(plan, [alias])).toMatchObject({ ok: true, value: {
    results: [{ tier: 'alias', spans: [{ start: 2, end: 7, unit: 'utf16' }] }],
  } });
});

test('duplicate IDs use the winning candidate text for UTF-16 conversion', () => {
  const { plan, candidates } = fixture('rank-007');
  const winner = candidates[0]!;
  const other = { ...winner, original_text: 'x', skeleton_distance_bp: 10000,
    keys: { normalized: 'x', compact_ascii: '', roman_key: 'x', roman_skeleton: 'x' } };
  const expected = rank(plan, [winner]);
  expect(expected).toMatchObject({ ok: true, value: {
    results: [{ spans: [{ start: 0, end: 19, unit: 'utf16' }] }],
  } });
  expect(rank(plan, [winner, other])).toEqual(expected);
  expect(rank(plan, [other, winner])).toEqual(expected);
});
