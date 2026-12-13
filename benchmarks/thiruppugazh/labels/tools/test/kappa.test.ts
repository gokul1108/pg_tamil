import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cohensKappa, kappaFile, type Verdict } from '../src/kappa.ts';

const base = {
  query: 'q',
  category: 'literary',
  split: 'dev',
  song_family: '6',
  edition_code: 'pilot-edition',
  edition_revision: '2026-12-01',
  accept: [{ song_number: '6', line_no: 1, spans: [] }],
  accept_song: null,
  confusable: [],
  annotator: 'r09',
  alias_served: false,
};

let dir: string;
let next = 0;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'label-kappa-'));
  vi.stubEnv('PG_TAMIL_FINAL_AUTH', undefined);
  next = 0;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

type Vote = { reviewer: string; verdict: Verdict };
function label(votes: Vote[], fields: Record<string, unknown> = {}) {
  const id = `q${String(++next).padStart(4, '0')}`;
  return { ...base, id, query: `query ${id}`, review: { state: 'proposed', votes }, ...fields };
}

/** `count` labels on which reviewer `a` voted `x` and reviewer `b` voted `y`. */
function pairs(count: number, a: string, x: Verdict, b: string, y: Verdict, fields: Record<string, unknown> = {}) {
  return Array.from({ length: count }, () => label([{ reviewer: a, verdict: x }, { reviewer: b, verdict: y }], fields));
}

async function run(rows: unknown[], category = 'literary', name = 'working.jsonl') {
  const path = join(dir, name);
  await writeFile(path, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  return kappaFile(path, category);
}

test('kappa of [[20,5],[10,15]] is 0.4', () => {
  expect(cohensKappa([[20, 5], [10, 15]])).toEqual({ kappa: 0.4, undefined_reason: null });
});

test('reads verdicts from review.votes', async () => {
  const rows = [
    ...pairs(20, 'r01', 'accept', 'r02', 'accept'),
    ...pairs(5, 'r01', 'accept', 'r02', 'reject'),
    ...pairs(10, 'r01', 'reject', 'r02', 'accept'),
    ...pairs(15, 'r01', 'reject', 'r02', 'reject'),
  ];
  expect(await run(rows)).toEqual({
    category: 'literary',
    verdicts: ['accept', 'reject'],
    labels: 50,
    excluded: [],
    reviewers: ['r01', 'r02'],
    table: [[20, 5], [10, 15]],
    kappa: 0.4,
    undefined_reason: null,
    pairs: [{ reviewers: ['r01', 'r02'], labels: 50, table: [[20, 5], [10, 15]], kappa: 0.4, undefined_reason: null }],
  });
});

test('vote order inside review.votes does not matter: rows are the lower reviewer id', async () => {
  const forward = await run([...pairs(3, 'r01', 'accept', 'r02', 'reject'), ...pairs(2, 'r01', 'reject', 'r02', 'reject')]);
  const backward = await run([...pairs(3, 'r02', 'reject', 'r01', 'accept'), ...pairs(2, 'r02', 'reject', 'r01', 'reject')]);
  expect(backward.table).toEqual([[0, 3], [0, 2]]);
  expect(backward).toEqual(forward);
});

test('only labels with exactly two votes count; labels with 0 or 1 votes are excluded and reported', async () => {
  const rows = [
    ...pairs(20, 'r01', 'accept', 'r02', 'accept'),
    ...pairs(5, 'r01', 'accept', 'r02', 'reject'),
    label([], { id: 'none' }),
    label([{ reviewer: 'r01', verdict: 'reject' }], { id: 'one' }),
    ...pairs(10, 'r01', 'reject', 'r02', 'accept'),
    ...pairs(15, 'r01', 'reject', 'r02', 'reject'),
  ];
  const result = await run(rows);
  expect(result.labels).toBe(50);
  expect(result.table).toEqual([[20, 5], [10, 15]]);
  expect(result.excluded).toEqual([{ id: 'none', votes: 0 }, { id: 'one', votes: 1 }]);
  expect(result.kappa).toBe(0.4);
});

test('labels of other categories are ignored, not excluded', async () => {
  const rows = [
    ...pairs(1, 'r01', 'accept', 'r02', 'reject'),
    ...pairs(1, 'r01', 'accept', 'r02', 'reject'),
    ...pairs(4, 'r03', 'accept', 'r04', 'accept', { category: 'tanglish' }),
    label([], { category: 'tanglish' }),
  ];
  const result = await run(rows);
  expect(result.labels).toBe(2);
  expect(result.excluded).toEqual([]);
  expect(result.reviewers).toEqual(['r01', 'r02']);
});

test('adjudicated or approved states do not change the verdicts used', async () => {
  const mixed = (state: string | null, i: number) => (state ?? ['proposed', 'approved', 'disputed', 'rejected'][i % 4]);
  const build = (state: string | null) => {
    next = 0;
    const rows = [
      ...pairs(6, 'r01', 'accept', 'r02', 'accept'),
      ...pairs(3, 'r01', 'accept', 'r02', 'reject'),
      ...pairs(2, 'r01', 'reject', 'r02', 'accept'),
      ...pairs(5, 'r01', 'reject', 'r02', 'reject'),
    ];
    return rows.map((row, i) => ({ ...row, review: { ...row.review, state: mixed(state, i) } }));
  };
  const proposed = await run(build('proposed'));
  expect(proposed.table).toEqual([[6, 3], [2, 5]]);
  for (const state of ['approved', 'disputed', 'rejected', null]) {
    expect(await run(build(state))).toEqual(proposed);
  }
});

test.each([
  ['every verdict is accept', pairs(4, 'r01', 'accept', 'r02', 'accept'), [[4, 0], [0, 0]], /every verdict is accept/],
  ['every verdict is reject', pairs(4, 'r01', 'reject', 'r02', 'reject'), [[0, 0], [0, 4]], /every verdict is reject/],
] as const)('kappa is undefined when %s', async (_, rows, table, reason) => {
  const result = await run([...rows]);
  expect(result.table).toEqual(table);
  expect(result.kappa).toBeNull();
  expect(result.undefined_reason).toMatch(reason);
  expect(result.pairs[0]!.undefined_reason).toMatch(reason);
});

test('kappa is undefined when no label in the category has two votes', async () => {
  const result = await run([label([], { id: 'none' }), label([{ reviewer: 'r01', verdict: 'accept' }], { id: 'one' })]);
  expect(result).toMatchObject({ labels: 0, reviewers: null, table: null, kappa: null, pairs: [] });
  expect(result.undefined_reason).toMatch(/no label.*two votes/);
  expect(result.excluded).toHaveLength(2);
});

test('cohensKappa handles complete disagreement and empty tables', () => {
  expect(cohensKappa([[0, 3], [3, 0]])).toEqual({ kappa: -1, undefined_reason: null });
  expect(cohensKappa([[0, 4], [0, 0]])).toEqual({ kappa: 0, undefined_reason: null });
  expect(cohensKappa([[0, 0], [0, 0]]).kappa).toBeNull();
  expect(cohensKappa([[3, 0], [0, 2]])).toEqual({ kappa: 1, undefined_reason: null });
});

test('reviewer pairs that differ within a category get one kappa each and no category kappa', async () => {
  const rows = [
    ...pairs(20, 'r01', 'accept', 'r02', 'accept'),
    ...pairs(5, 'r01', 'accept', 'r02', 'reject'),
    ...pairs(10, 'r01', 'reject', 'r02', 'accept'),
    ...pairs(15, 'r01', 'reject', 'r02', 'reject'),
    ...pairs(3, 'r04', 'accept', 'r03', 'accept'),
    ...pairs(1, 'r04', 'reject', 'r03', 'accept'),
    ...pairs(2, 'r03', 'reject', 'r04', 'reject'),
  ];
  const result = await run(rows);
  expect(result.labels).toBe(56);
  expect(result.reviewers).toBeNull();
  expect(result.table).toBeNull();
  expect(result.kappa).toBeNull();
  expect(result.undefined_reason).toMatch(/2 reviewer pairs/);
  expect(result.pairs).toEqual([
    { reviewers: ['r01', 'r02'], labels: 50, table: [[20, 5], [10, 15]], kappa: 0.4, undefined_reason: null },
    { reviewers: ['r03', 'r04'], labels: 6, table: [[3, 1], [0, 2]], kappa: 2 / 3, undefined_reason: null },
  ]);
});

test('rejects an unknown category', async () => {
  await expect(run([], 'other')).rejects.toThrow(/category/);
});

test('reads through the harness loader, so the held-out guard and schema still apply', async () => {
  await expect(run([], 'literary', 'test.jsonl')).rejects.toThrow(/held-out/);
  await expect(run([label([], { split: 'test' })])).rejects.toThrow(/held-out/);
  await expect(run([label([{ reviewer: 'r09', verdict: 'accept' }])])).rejects.toThrow(/annotator/);
});
