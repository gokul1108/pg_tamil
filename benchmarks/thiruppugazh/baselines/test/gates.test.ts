import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import type { RunResult, SystemResult } from '@pg-tamil/harness/src/run.ts';
import { gateCriteria, renderGate } from '../src/gates.ts';

const line = { song_number: '6', line_no: 1 };
const hit: SystemResult = { status: 'ok', candidates: [line], lines: [{ ...line, score: 9000 }], songs: [] };
const miss: SystemResult = { status: 'no_confident_match', candidates: [], lines: [], songs: [] };
const late: SystemResult = { ...hit, lines: [{ song_number: 'X', line_no: 1, score: 9500 }, ...hit.lines] };

function label(id: string, category: Label['category'], over: Partial<Label> = {}): Label {
  const negative = category === 'negative';
  return {
    id, query: id, category, split: 'dev', song_family: negative ? `neg-${id}` : id,
    edition_code: 'pilot-edition', edition_revision: '2026-12-01',
    accept: negative ? [] : [{ song_number: '20', line_no: 1, spans: [] }], accept_song: null, confusable: [],
    annotator: 'r0', review: { state: 'approved', votes: [] }, alias_served: false, ...over,
  };
}
const many = (n: number, category: Label['category'], over?: (i: number) => Partial<Label>) =>
  Array.from({ length: n }, (_, i) => label(`${category}${over ? 'o' : ''}${i}`, category, over?.(i)));
const target = { song_number: '20', line_no: 1 };
const found: SystemResult = { ...hit, candidates: [target], lines: [{ ...target, score: 9000 }] };

/** Exactly the dev minima: 10 of the 150 Tanglish labels are opening spellings from five readers. */
const opening = many(10, 'tanglish', i => ({ song_family: '6', annotator: `r${i % 5}`, accept: [{ ...line, spans: [] }] }));
const labels = [...opening, ...many(140, 'tanglish'), ...many(120, 'typo'), ...many(100, 'negative'), ...many(50, 'exact')];
type Pick = (l: Label, i: number) => SystemResult;
const right = (l: Label) => l.category === 'negative' ? miss : l.song_family === '6' ? hit : found;
const runs = (d: Pick, c: Pick = l => l.category === 'exact' ? found : miss, set = labels): RunResult[] =>
  [['C', c], ['D', d]].map(([system, pick]) => ({
    system: system as string, outcomes: set.map((l, i) => ({ label: l, result: (pick as Pick)(l, i), ms: 0 })),
  }));
const status = (r: RunResult[], gate: 'G4' | 'G8' = 'G4') =>
  Object.fromEntries(gateCriteria(gate, r).map(c => [c.id, c.met]));

test('every G4 criterion is met at the dev minima with a clear improvement', () => {
  expect(status(runs(right))).toEqual({
    'tanglish-gain': true, 'typo-gain': true, 'tanglish-recall': true, 'typo-recall': true,
    'negative-rate': true, opening: true, exact: true,
  });
});

test('no improvement over C fails both gain criteria', () => {
  expect(status(runs(right, right))).toMatchObject({ 'tanglish-gain': false, 'typo-gain': false });
});

test('a gain whose interval reaches 0 is not met, even with a positive average', () => {
  // D finds one typo that C misses, so the average is above 0 and the lower bound is 0.
  const almost: Pick = l => l.id === 'typo0' ? miss : right(l);
  const [, typo] = gateCriteria('G4', runs(right, almost));
  expect(typo).toMatchObject({ id: 'typo-gain', met: false });
  expect(typo!.evidence).toContain('0.8 points [0.0,');
});

test('thresholds are inclusive and G8 is stricter', () => {
  // 12 of 120 typo targets lost and 10 of 100 negatives answered: exactly 90% and 10%.
  const edge: Pick = l => {
    const i = Number(/\d+$/.exec(l.id)![0]);
    if (l.category === 'typo' && i < 12) return miss;
    return l.category === 'negative' && i < 10 ? hit : right(l);
  };
  expect(status(runs(edge))).toMatchObject({ 'typo-recall': true, 'negative-rate': true });
  expect(status(runs(edge), 'G8')).toMatchObject({ 'typo-recall': false, 'negative-rate': false });
  const over: Pick = (l, i) => l.id === 'negative10' ? hit : edge(l, i);
  expect(status(runs(over))).toMatchObject({ 'negative-rate': false });
});

test('one opening spelling or exact query below rank one fails its criterion', () => {
  expect(status(runs(l => l.id === 'tanglisho3' ? late : right(l)))).toMatchObject({ opening: false, exact: true });
  expect(status(runs(l => l.id === 'exact3' ? miss : right(l)))).toMatchObject({ opening: true, exact: false });
});

test('too little evidence never meets a criterion', () => {
  const few = labels.filter(l => l.id !== 'exact0' && l.id !== 'typo0' && l.id !== 'negative0');
  expect(status(runs(right, undefined, few))).toMatchObject({ 'typo-gain': false, 'typo-recall': false, 'negative-rate': false, exact: false, 'tanglish-gain': true });
  expect(gateCriteria('G4', runs(right, undefined, few)).find(c => c.id === 'exact')!.evidence).toContain('49 of 50');
  const fourReaders = labels.map(l => l.song_family === '6' && l.annotator === 'r4' ? { ...l, annotator: 'r3' } : l);
  expect(status(runs(right, undefined, fourReaders))).toMatchObject({ opening: false });
  expect(Object.values(status(runs(right, undefined, []))).every(met => met === false)).toBe(true);
});

test('alias-served labels do not count toward the gate', () => {
  const served = labels.map(l => l.id === 'exact0' ? { ...l, alias_served: true } : l);
  expect(status(runs(right, undefined, served))).toMatchObject({ exact: false });
});

test('G8 has no opening-line criterion because family 6 stays in dev', () => {
  expect(status(runs(right), 'G8')).not.toHaveProperty('opening');
});

test('renders met and not met without claiming a gate decision', () => {
  const md = renderGate('G4', runs(right, right));
  expect(md).toMatch(/^\| .*Tanglish.* \| Not met \|/m);
  expect(md).toMatch(/^\| .*[Ee]xact.* \| Met \|/m);
  expect(md).toContain('does not decide the gate');
});
