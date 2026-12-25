import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import type { RunResult } from '@pg-tamil/harness/src/run.ts';
import { renderKural, warmUp } from '../src/report.ts';
import { SETS, type QuerySet } from '../src/queries.ts';

const label = (id: string, extra: Partial<Label>): Label => ({
  id, query: id, category: 'exact', split: 'dev', song_family: id, edition_code: 'e', edition_revision: 'r',
  accept: [], accept_song: null, confusable: [], annotator: 'script', review: { state: 'proposed', votes: [] }, alias_served: false, ...extra,
});
const at = (song_number: string) => ({ song_number, line_no: 1, score: 1 });
const set = (name: string, labels: Label[]): QuerySet => ({ ...SETS.find(s => s.name === name)!, labels }) as QuerySet;
const sets = [
  set('tamil-line', [label('l1', { accept: [{ song_number: '1', line_no: 1, spans: [] }] }), label('l2', { accept: [{ song_number: '2', line_no: 1, spans: [] }] })]),
  set('tamil-couplet', [label('c1', { category: 'cross_line', accept_song: { song_number: '3', supporting_lines: [1, 2] } })]),
  set('tamil-absent', [label('n1', { category: 'negative', song_family: 'neg-n1' })]),
];
const labels = sets.flatMap(s => s.labels);
/** One list of ranked kurals per label. Empty means no confident match. */
const run = (system: string, answers: string[][]): RunResult => ({ system, outcomes: labels.map((l, i) => ({
  label: l, ms: i + 1,
  result: {
    status: answers[i]!.length ? 'ok' : 'no_confident_match', candidates: [], lines: answers[i]!.map(at),
    songs: answers[i]!.map(song_number => ({ song_number, supporting_lines: [1], score: 1 })),
  },
})) });

const report = renderKural(sets, [
  run('C', [['9'], ['2'], ['3'], ['5']]),
  run('D', [['1'], ['7', '2'], ['3'], []]),
], { note: 'x' });
const row = (heading: string, title: string) =>
  report.split(`## ${heading}`)[1]!.split('\n').find(l => l.startsWith(`| ${title}`));

test('counts the right kural in first place and in the top five', () => {
  expect(row('Right answer first', SETS[0].title)).toMatch(/\| 2 \| 50\.0% \| \*\*50\.0%\*\* \|$/);
  expect(row('Right answer in the top five', SETS[0].title)).toMatch(/\| 2 \| 50\.0% \| \*\*100\.0%\*\* \|$/);
});

test('scores a whole kural by its number', () => {
  expect(row('Right answer first', 'Tamil, the whole kural')).toMatch(/\| 1 \| 100\.0% \| \*\*100\.0%\*\* \|$/);
});

test('counts confident answers to absent lines', () => {
  expect(row('Wrong answer to a text that is not there', 'Tamil, a line of another work')).toMatch(/\| 1 \| 100\.0% \| \*\*0\.0%\*\* \|$/);
});

test('lists confident answers of pg_tamil to absent lines', () => {
  expect(report).not.toContain('## Every wrong answer');
  const bad = renderKural(sets, [run('D', [['1'], ['2'], ['3'], ['8']])], {});
  expect(bad).toContain('| n1 | n1 | 8, line 1 |');
});

test('tells the right kural with another line from an unrelated kural', () => {
  const only = [set('tamil-line', ['1', '4'].map((song, i) => label(`w${i + 1}`, { accept: [{ song_number: song, line_no: 2, spans: [] }] })))];
  const outcomes = only[0]!.labels.map(l => ({ label: l, ms: 1, result: {
    status: 'ok' as const, candidates: [], lines: [at('1')], songs: [{ song_number: '1', supporting_lines: [1], score: 1 }],
  } }));
  const misses = renderKural(only, [{ system: 'D', outcomes }], {}).split('## Every miss of pg_tamil')[1]!;
  expect(misses).toContain('| w1 | w1 | 1 | right kural, other line |');
  expect(misses).toContain('| w2 | w2 | 4 | other kurals only |');
});

test('lists every query pg_tamil did not put first', () => {
  const misses = report.split('## Every miss of pg_tamil')[1]!;
  expect(misses).toContain('| l2 | l2 | 2 | 2nd |');
  expect(misses).not.toContain('| l1 |');
  expect(misses).not.toContain('| n1 |');
});

test('states the real number of warm-up queries', () => {
  expect(warmUp(labels)).toHaveLength(1);
  expect(report).toContain('after 1 untimed warm-up queries');
});

test('the SQL example is shown but is no baseline', () => {
  const runs = [run('C', [['9'], ['9'], ['3'], ['5']]), run('D', [['1'], ['7', '2'], ['3'], []]), run('S', [['1'], ['2'], ['3'], []])];
  const text = renderKural(sets, runs, {});
  expect(text.split('\n').find(l => l.startsWith(`| ${SETS[0].title}`))).toMatch(/\| 2 \| 0\.0% \| \*\*50\.0%\*\* \| 100\.0% \|$/);
  const details = text.split('## Details')[1]!;
  expect(details).toContain('| D − C |');
  expect(details).not.toContain('− S |');
  expect(details).not.toContain('| S |');
  expect(text).toContain('## The SQL example\n\nIt gave the same lines, kurals and scores as pg_tamil in the application for 3 of 4 queries.');
  expect(report).not.toContain('## The SQL example');
});

test('a query cannot change the report', () => {
  const query = 'a | b ![x](https://example.org) <b> `c`';
  const only = [set('tamil-line', [label('x1', { query, accept: [{ song_number: '1', line_no: 1, spans: [] }] })])];
  const outcomes = only[0]!.labels.map(l => ({ label: l, ms: 1, result: { status: 'no_confident_match' as const, candidates: [], lines: [], songs: [] } }));
  const row = renderKural(only, [{ system: 'D', outcomes }], {}).split('\n').find(l => l.startsWith('| x1'));
  expect(row).toBe('| x1 | a \\| b \\!\\[x\\]\\(https\\:\\/\\/example\\.org\\) \\<b\\> \\`c\\` | 1 | no answer |');
});

test('says how an answer is judged when only whole kurals count', () => {
  expect(report).toContain('For every other query it is the line itself.');
  const whole = renderKural(sets.filter(s => s.category !== 'exact'), [run('D', [['1'], ['2'], ['3'], []])], {});
  expect(whole).not.toContain('it is the line itself');
  expect(whole).toContain('The right answer is the number of the kural, whichever part of it the query has.');
});
