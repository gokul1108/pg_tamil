import { expect, test } from 'vitest';
import { compareRuns, renderComparison, strongestBaseline } from '../src/compare.ts';
import { abstain, acceptOf, distractors, mkLabel, mkRun, okLines } from './helpers.ts';

const right = { song_number: '1', line_no: 1 };
const labels = Array.from({ length: 6 }, (_, i) =>
  mkLabel({ id: `t${i}`, song_family: String(i), accept: [acceptOf('1', 1)] }));
/** A run that finds the first `hits` labels at rank `at` and misses the others. */
const finding = (system: string, hits: number, at = 1) => mkRun(labels.map((l, i) =>
  [l, i < hits ? okLines([...distractors(at - 1), right]) : abstain()]), system);

test('pairs the same labels and reports difference, discordant counts and McNemar p', () => {
  const rows = compareRuns(finding('D', 6), finding('C', 1), 'tanglish');
  expect(rows.map(r => r.metric)).toEqual(['Hit@5', 'Hit@1']);
  // D alone finds 5 labels, C alone finds none: p = 2 * (1/2)^5.
  expect(rows[0]).toMatchObject({ n: 6, a: 1, onlyA: 5, onlyB: 0, p: 0.0625 });
  expect(rows[0]!.b).toBeCloseTo(1 / 6);
  expect(rows[0]!.diff.estimate).toBeCloseTo(5 / 6);
  expect(rows[0]!.diff.lo).toBeGreaterThan(0);
});

test('resamples whole song families, so one family gives a zero-width interval', () => {
  const same = labels.map(l => ({ ...l, song_family: 'one' }));
  const run = (system: string, hits: number) => mkRun(same.map((l, i) => [l, i < hits ? okLines([right]) : abstain()]), system);
  const { diff } = compareRuns(run('D', 4), run('C', 1), 'tanglish')[0]!;
  expect([diff.lo, diff.hi]).toEqual([0.5, 0.5]);
});

test('negative labels compare false-confident answers and cross-line labels compare songs', () => {
  const neg = mkLabel({ id: 'n', category: 'negative' });
  expect(compareRuns(mkRun([[neg, abstain()]], 'D'), mkRun([[neg, okLines(distractors(1))]], 'C'), 'negative'))
    .toMatchObject([{ metric: 'False-confident rate', a: 0, b: 1, onlyA: 0, onlyB: 1 }]);
  const cross = mkLabel({ id: 'x', category: 'cross_line', accept_song: { song_number: '1', supporting_lines: [1, 2] } });
  // The right song with the wrong lines is a song hit only.
  const wrongLines = { ...okLines([]), songs: [{ song_number: '1', supporting_lines: [3], score: 7000 }] };
  const songs = { ...okLines([]), songs: [{ song_number: '1', supporting_lines: [1, 2], score: 7000 }] };
  expect(compareRuns(mkRun([[cross, songs]], 'D'), mkRun([[cross, wrongLines]], 'C'), 'cross_line'))
    .toMatchObject([{ metric: 'Cross-line Hit@5', a: 1, b: 0 }, { metric: 'Song Hit@5', a: 1, b: 1 }]);
});

test('refuses runs over different labels', () => {
  const other = mkRun([[mkLabel({ id: 'other', accept: [acceptOf('1', 1)] }), abstain()]], 'C');
  expect(() => compareRuns(finding('D', 6), other, 'tanglish')).toThrow('same labels');
});

test('the strongest baseline is chosen per category, with MRR breaking Hit@5 ties', () => {
  const baselines = [finding('A', 3), finding('B', 3, 2), finding('C', 2)];
  expect(strongestBaseline(baselines, 'tanglish')?.system).toBe('A');
  expect(strongestBaseline([finding('A', 1), finding('C', 2)], 'tanglish')?.system).toBe('C');
  const neg = mkLabel({ id: 'n', category: 'negative' });
  expect(strongestBaseline([mkRun([[neg, okLines(distractors(1))]], 'A'), mkRun([[neg, abstain()]], 'C')], 'negative')?.system).toBe('C');
  expect(strongestBaseline(baselines, 'typo')).toBeUndefined();
});

test('renders one row per category and metric', () => {
  const md = renderComparison([[finding('D', 6), finding('C', 1), 'tanglish']]);
  expect(md).toMatch(/^\| tanglish \| Hit@5 \| D − C \| 6 \| 100\.0% \| 16\.7% \| \+83\.3 \[/m);
  expect(md).toContain('| 5 / 0 | 0.0625 |');
});
