import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { sample } from '../../db/test/database.ts';
import { checkSpellings, measure, openingLine } from '../../../../../scripts/check-g3.ts';

const spellings = Array.from({ length: 10 }, (_, i) => ({
  query: 'query ' + i, annotator: 'reader-' + (i % 5),
  category: 'tanglish', accept: [{ song_number: '6', line_no: 1 }],
}));

test('G3 requires ten opening-line spellings from five readers', () => {
  expect(checkSpellings(spellings)).toBe(5);
  expect(() => checkSpellings(spellings.slice(1))).toThrow(/10/);
  expect(() => checkSpellings(spellings.map(s => ({ ...s, annotator: 'same' })))).toThrow(/5/);
  expect(() => checkSpellings([...spellings, { ...spellings[0]!, accept: [] }])).toThrow(/6\/1/);
});

test('only Branch C counts, at most 3500 basis points, in actual branch order', () => {
  const target = { branch: 'c', song_number: '6', line_no: 1, skeleton_distance_bp: 3500 };
  const literal = { ...target, branch: 'a', skeleton_distance_bp: null };
  expect(openingLine([literal])).toEqual({ rank: null, skeleton_distance_bp: null, passed: false });
  expect(openingLine([literal, { ...target, line_no: 2 }, target])).toEqual({
    rank: 2, skeleton_distance_bp: 3500, passed: true,
  });
  expect(openingLine([{ ...target, skeleton_distance_bp: 3501 }]).passed).toBe(false);
});

test('sample measures the real Branch C rank and distance without passing the pilot prerequisite', async () => {
  const report = await measure(sample, ['muthai tharu pathi', 'a', '123', 'a'.repeat(201), 'muthai tharu pathi']);
  expect(report.songs).toBe(5);
  expect(report.rows[0]).toEqual({
    query: 'muthai tharu pathi', literal_skeleton: 'mutaitarupati',
    rank: 1, production_rank: 1, production_distance_bp: 714, skeleton_distance_bp: 714, passed: true,
  });
  expect(report.rows[1]).toMatchObject({ rank: null, passed: false });
  expect(report.rows[2]).toMatchObject({ query: '123', error: 'EmptyQuery', passed: false });
  expect(report.rows[3]).toMatchObject({ error: 'QueryTooLong', passed: false });
  expect(report.rows[4]).toEqual(report.rows[0]);
}, 60_000);

test('the CLI rejects a small pilot before opening a database or reading submissions', () => {
  const cli = fileURLToPath(new URL('../../../../../scripts/check-g3.ts', import.meta.url));
  const run = spawnSync(process.execPath, [cli, 'absent.csv', '--edition', sample], {
    encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'invalid' },
  });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('licensed 20-song pilot');
});
