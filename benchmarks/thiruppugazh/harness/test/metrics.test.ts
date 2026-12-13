import { describe, expect, test } from 'vitest';
import {
  ambiguousRecallAt5,
  byCategory,
  candidateRecall,
  hitAt,
  mrr,
  negativeFalseConfidentRate,
  songHitAt,
} from '../src/metrics.ts';
import { runSystem, type SearchSystem, type SystemResult } from '../src/run.ts';
import { abstain, acceptOf, distractors, mkLabel, mkRun, okLines } from './helpers.ts';

/**
 * Six positive labels whose correct answers sit at ranks 1, 1, 1, 2, 3 and
 * absent (phases.md T0.4), plus one negative label that line metrics ignore.
 */
function sixLabelRun() {
  const ranks = [1, 1, 1, 2, 3, null];
  const outcomes = ranks.map((rank, i): [ReturnType<typeof mkLabel>, SystemResult] => {
    const song = String(i + 1);
    const label = mkLabel({ id: `p${i}`, song_family: song, accept: [acceptOf(song, 1)] });
    const lines = rank === null ? distractors(7) : [...distractors(rank - 1), { song_number: song, line_no: 1 }, ...distractors(2)];
    return [label, okLines(lines)];
  });
  outcomes.push([mkLabel({ id: 'n0', category: 'negative' }), abstain()]);
  return mkRun(outcomes);
}

describe('line metrics', () => {
  test('hit@1, hit@5, mrr on 6 hand-built labels', () => {
    const run = sixLabelRun();
    expect(hitAt(run, 1)).toBeCloseTo(0.5, 4);
    expect(hitAt(run, 5)).toBeCloseTo(0.8333, 4);
    expect(mrr(run)).toBeCloseTo(0.6389, 4);
  });

  test('hit@2 counts the rank-2 answer', () => {
    expect(hitAt(sixLabelRun(), 2)).toBeCloseTo(4 / 6, 4);
  });

  test('any accepted line counts; the best-ranked one sets the rank', () => {
    const label = mkLabel({ id: 'a', accept: [acceptOf('9', 4), acceptOf('9', 2)] });
    const run = mkRun([[label, okLines([...distractors(1), { song_number: '9', line_no: 2 }, { song_number: '9', line_no: 4 }])]]);
    expect(hitAt(run, 1)).toBe(0);
    expect(hitAt(run, 2)).toBe(1);
    expect(mrr(run)).toBeCloseTo(0.5, 6);
  });

  test('a positive label answered with no_confident_match is a miss', () => {
    const label = mkLabel({ id: 'a', accept: [acceptOf('9', 1)] });
    const run = mkRun([[label, abstain([{ song_number: '9', line_no: 1 }])]]);
    expect(hitAt(run, 5)).toBe(0);
    expect(mrr(run)).toBe(0);
  });

  test('no_confident_match is a miss even when its lines and songs hold the answer', () => {
    const hit = { song_number: '9', line_no: 1 };
    const result: SystemResult = {
      status: 'no_confident_match',
      candidates: [hit],
      lines: [{ ...hit, score: 1000 }],
      songs: [{ song_number: '9', supporting_lines: [1], score: 1000 }],
    };
    const line = mkLabel({ id: 'a', accept: [acceptOf('9', 1)] });
    const amb = mkLabel({ id: 'b', category: 'ambiguous', accept: [acceptOf('9', 1)] });
    const run = mkRun([
      [line, result],
      [amb, result],
    ]);
    expect(hitAt(run, 5)).toBe(0);
    expect(mrr(run)).toBe(0);
    expect(songHitAt(run, 5)).toBe(0);
    expect(ambiguousRecallAt5(run)).toBe(0);
  });

  test('a run with no positive labels has NaN line metrics', () => {
    const run = mkRun([[mkLabel({ id: 'n', category: 'negative' }), abstain()]]);
    expect(hitAt(run, 1)).toBeNaN();
    expect(mrr(run)).toBeNaN();
  });
});

describe('song metrics', () => {
  test('song hit@5 uses accept_song and the songs of accepted lines', () => {
    const cross = mkLabel({
      id: 'c',
      category: 'cross_line',
      accept_song: { song_number: '7', supporting_lines: [1, 3] },
    });
    const line = mkLabel({ id: 'l', accept: [acceptOf('8', 2)] });
    const miss = mkLabel({ id: 'm', accept: [acceptOf('5', 2)] });
    const songs = (nums: string[]): SystemResult => ({
      status: 'ok',
      candidates: [],
      lines: [],
      songs: nums.map((song_number, i) => ({ song_number, supporting_lines: [1], score: 100 - i })),
    });
    const run = mkRun([
      [cross, songs(['1', '2', '3', '4', '7'])],
      [line, songs(['8'])],
      [miss, songs(['1', '2', '3', '4', '6', '5'])],
    ]);
    expect(songHitAt(run, 5)).toBeCloseTo(2 / 3, 6);
  });
});

describe('candidate recall', () => {
  test('candidate recall counts accept lines present in candidates', () => {
    const two = mkLabel({ id: 'a', accept: [acceptOf('1', 1), acceptOf('1', 2)] });
    const one = mkLabel({ id: 'b', song_family: '2', accept: [acceptOf('2', 5)] });
    const run = mkRun([
      // Ranked output is irrelevant: only the pre-ranking candidates count.
      [two, abstain([{ song_number: '1', line_no: 2 }, ...distractors(3)])],
      [one, okLines([], [{ song_number: '2', line_no: 5 }])],
    ]);
    expect(candidateRecall(run)).toBeCloseTo(2 / 3, 6);
  });

  test('negative labels do not enter candidate recall', () => {
    const run = mkRun([
      [mkLabel({ id: 'a', accept: [acceptOf('1', 1)] }), okLines([], [{ song_number: '1', line_no: 1 }])],
      [mkLabel({ id: 'n', category: 'negative' }), okLines(distractors(3))],
    ]);
    expect(candidateRecall(run)).toBe(1);
  });
});

describe('negative false-confident rate', () => {
  const neg = (id: string) => mkLabel({ id, category: 'negative' });

  test('negative label with status ok and a line counts as false-confident', () => {
    expect(negativeFalseConfidentRate(mkRun([[neg('n1'), okLines(distractors(1))]]))).toBe(1);
  });

  test('negative label with no_confident_match is not false-confident', () => {
    expect(negativeFalseConfidentRate(mkRun([[neg('n1'), abstain(distractors(4))]]))).toBe(0);
  });

  test('negative label answered by a song only counts as false-confident', () => {
    const songOnly: SystemResult = {
      status: 'ok',
      candidates: [],
      lines: [],
      songs: [{ song_number: '3', supporting_lines: [1, 2], score: 10 }],
    };
    expect(negativeFalseConfidentRate(mkRun([[neg('n1'), songOnly]]))).toBe(1);
  });

  test('rate is over negative labels only', () => {
    const run = mkRun([
      [neg('n1'), okLines(distractors(1))],
      [neg('n2'), abstain()],
      [neg('n3'), abstain()],
      [neg('n4'), abstain()],
      [mkLabel({ id: 'p', accept: [acceptOf('1', 1)] }), okLines(distractors(1))],
    ]);
    expect(negativeFalseConfidentRate(run)).toBeCloseTo(0.25, 6);
  });
});

describe('ambiguous recall@5', () => {
  test('averages the fraction of accepted lines in the top five per ambiguous label', () => {
    const half = mkLabel({ id: 'a', category: 'ambiguous', accept: [acceptOf('1', 1), acceptOf('2', 1)] });
    const full = mkLabel({ id: 'b', category: 'ambiguous', accept: [acceptOf('3', 1)] });
    const other = mkLabel({ id: 'c', accept: [acceptOf('4', 1)] });
    const run = mkRun([
      [half, okLines([{ song_number: '1', line_no: 1 }, ...distractors(4), { song_number: '2', line_no: 1 }])],
      [full, okLines([{ song_number: '3', line_no: 1 }])],
      [other, okLines([])],
    ]);
    expect(ambiguousRecallAt5(run)).toBeCloseTo(0.75, 6);
  });
});

describe('byCategory', () => {
  test('splits the run and computes each category on its own labels', () => {
    const run = mkRun([
      [mkLabel({ id: 't1', category: 'tanglish', accept: [acceptOf('1', 1)] }), okLines([{ song_number: '1', line_no: 1 }])],
      [mkLabel({ id: 't2', category: 'tanglish', accept: [acceptOf('2', 1)] }), okLines(distractors(6))],
      [mkLabel({ id: 'e1', category: 'exact', accept: [acceptOf('3', 1)] }), okLines([{ song_number: '3', line_no: 1 }])],
      [mkLabel({ id: 'n1', category: 'negative' }), okLines(distractors(1))],
    ]);
    const cats = byCategory(run);
    expect(Object.keys(cats).sort()).toEqual(['exact', 'negative', 'tanglish']);
    expect(cats.tanglish?.n).toBe(2);
    expect(cats.tanglish?.hit5).toBeCloseTo(0.5, 6);
    expect(cats.exact?.hit1).toBe(1);
    expect(cats.negative?.falseConfidentRate).toBe(1);
    expect(cats.negative?.hit1).toBeNaN();
  });
});

describe('runSystem', () => {
  test('queries the system once per label, in order, and keeps results', async () => {
    const seen: string[] = [];
    const sys: SearchSystem = {
      name: 'echo',
      async search(query) {
        seen.push(query);
        return abstain();
      },
    };
    const labels = [mkLabel({ id: 'a', query: 'muthai' }), mkLabel({ id: 'b', query: 'tharu' })];
    const run = await runSystem(sys, labels);
    expect(seen).toEqual(['muthai', 'tharu']);
    expect(run.system).toBe('echo');
    expect(run.outcomes.map((o) => o.label.id)).toEqual(['a', 'b']);
    expect(run.outcomes[0]?.result.status).toBe('no_confident_match');
    expect(run.outcomes[0]?.ms).toBeGreaterThanOrEqual(0);
  });

  test('a failing search names the label', async () => {
    const sys: SearchSystem = {
      name: 'broken',
      async search() {
        throw new Error('boom');
      },
    };
    await expect(runSystem(sys, [mkLabel({ id: 'q42' })])).rejects.toThrow(/q42.*boom/);
  });
});
