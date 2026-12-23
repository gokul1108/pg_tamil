import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import type { RunResult, SystemResult } from '@pg-tamil/harness/src/run.ts';
import { gateCriteria, releaseCriteria, renderGate, renderRelease } from '../src/gates.ts';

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
const g3 = opening.map(({ query, annotator }) => ({ query, annotator }));
const status = (r: RunResult[]) => Object.fromEntries(gateCriteria(r, g3).map(c => [c.id, c.met]));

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
  const [, typo] = gateCriteria(runs(right, almost), g3);
  expect(typo).toMatchObject({ id: 'typo-gain', met: false });
  expect(typo!.evidence).toContain('0.8 points [0.0,');
});

test('thresholds are inclusive', () => {
  // 12 of 120 typo targets lost and 10 of 100 negatives answered: exactly 90% and 10%.
  const edge: Pick = l => {
    const i = Number(/\d+$/.exec(l.id)![0]);
    if (l.category === 'typo' && i < 12) return miss;
    return l.category === 'negative' && i < 10 ? hit : right(l);
  };
  expect(status(runs(edge))).toMatchObject({ 'typo-recall': true, 'negative-rate': true });
  expect(status(runs((l, i) => l.id === 'typo12' ? miss : edge(l, i)))).toMatchObject({ 'typo-recall': false });
  expect(status(runs((l, i) => l.id === 'negative10' ? hit : edge(l, i)))).toMatchObject({ 'negative-rate': false });
});

test('one opening spelling or exact query below rank one fails its criterion', () => {
  expect(status(runs(l => l.id === 'tanglisho3' ? late : right(l)))).toMatchObject({ opening: false, exact: true });
  expect(status(runs(l => l.id === 'exact3' ? miss : right(l)))).toMatchObject({ opening: true, exact: false });
});

test('too little evidence never meets a criterion', () => {
  const few = labels.filter(l => l.id !== 'exact0' && l.id !== 'typo0' && l.id !== 'negative0');
  expect(status(runs(right, undefined, few))).toMatchObject({ 'typo-gain': false, 'typo-recall': false, 'negative-rate': false, exact: false, 'tanglish-gain': true });
  expect(gateCriteria(runs(right, undefined, few), g3).find(c => c.id === 'exact')!.evidence).toContain('49 of 50');
  expect(Object.values(status(runs(right, undefined, []))).every(met => met === false)).toBe(true);
});

test('alias-served labels do not count toward the gate', () => {
  const served = labels.map(l => l.id === 'exact0' ? { ...l, alias_served: true } : l);
  expect(status(runs(right, undefined, served))).toMatchObject({ exact: false });
});

test('labels without an accepted line do not count toward a minimum', () => {
  const hollow = labels.map(l => l.category === 'tanglish' && l.song_family !== '6' ? { ...l, accept: [] } : l);
  const result = gateCriteria(runs(right, undefined, hollow), g3);
  expect(result.find(c => c.id === 'tanglish-gain')).toMatchObject({ met: false, evidence: expect.stringContaining('10 of 150') });
  expect(result.find(c => c.id === 'tanglish-recall')).toMatchObject({ met: false });
});

test('the opening criterion covers exactly the G3 submissions', () => {
  const opened = (r: RunResult[], submissions: typeof g3 | undefined) => gateCriteria(r, submissions).find(c => c.id === 'opening')!;
  expect(opened(runs(right), undefined)).toMatchObject({ met: false, evidence: expect.stringContaining('--g3') });
  // Ten good spellings do not make up for a G3 spelling that has no label.
  expect(opened(runs(right), [...g3, { query: 'unlabelled', annotator: 'r9' }]))
    .toMatchObject({ met: false, evidence: expect.stringContaining('10 of 11') });
  // Reader IDs are trimmed as in G3, so this is still four readers.
  expect(opened(runs(right), g3.map(s => s.annotator === 'r4' ? { ...s, annotator: ' r3 ' } : s)).met).toBe(false);
  expect(opened(runs(right), g3.slice(1)).met).toBe(false);
});

test('another accepted line at rank one is not the opening line', () => {
  const both = labels.map(l => l.id === 'tanglisho0'
    ? { ...l, accept: [...l.accept, { song_number: '6', line_no: 2, spans: [] }] } : l);
  const second: SystemResult = { ...hit, lines: [{ song_number: '6', line_no: 2, score: 9500 }, ...hit.lines] };
  expect(status(runs(l => l.id === 'tanglisho0' ? second : right(l), undefined, both))).toMatchObject({ opening: false, 'tanglish-gain': true });
});

test('renders met and not met without claiming a gate decision', () => {
  const md = renderGate(runs(right, right), g3);
  expect(md).toMatch(/^\| .*Tanglish.* \| Not met \|/m);
  expect(md).toMatch(/^\| .*[Ee]xact.* \| Met \|/m);
  expect(md).toContain('does not decide the gate');
});

/** Exactly the C17 test minima, plus one literary label. */
const heldOut = [
  ...many(100, 'tanglish'), ...many(100, 'typo'), ...many(80, 'negative'), ...many(40, 'exact'), ...many(1, 'literary'),
].map((l): Label => ({ ...l, split: 'test' }));
const released = (d: Pick, c?: Pick, set = heldOut) =>
  Object.fromEntries(releaseCriteria(runs(d, c, set)).map(c => [c.id, c.met]));
const index = (l: Label) => Number(/\d+$/.exec(l.id)![0]);

test('every G8 criterion is met at the held-out minima, without an opening-line criterion', () => {
  expect(released(right)).toEqual({
    'tanglish-gain': true, 'typo-gain': true, 'tanglish-recall': true, 'typo-recall': true, 'negative-rate': true, exact: true,
  });
});

test('G8 thresholds are stricter than G4 and inclusive', () => {
  // 2 of 100 typo targets lost and 4 of 80 negatives answered: exactly 98% and 5%.
  const edge: Pick = l => {
    if (l.category === 'typo' && index(l) < 2) return miss;
    return l.category === 'negative' && index(l) < 4 ? hit : right(l);
  };
  expect(released(edge)).toMatchObject({ 'typo-recall': true, 'negative-rate': true });
  expect(released((l, i) => l.id === 'typo2' ? miss : edge(l, i))).toMatchObject({ 'typo-recall': false, 'tanglish-recall': true });
  expect(released((l, i) => l.id === 'negative4' ? hit : edge(l, i))).toMatchObject({ 'negative-rate': false });
  expect(released(l => l.id === 'exact3' ? miss : right(l))).toMatchObject({ exact: false });
  expect(released(right, right)).toMatchObject({ 'tanglish-gain': false, 'typo-gain': false });
});

test('G8 counts unseen labels against the held-out minima', () => {
  const served = heldOut.map(l => l.id === 'typo0' ? { ...l, alias_served: true } : l);
  const typo = releaseCriteria(runs(right, undefined, served)).find(c => c.id === 'typo-recall')!;
  expect(typo).toMatchObject({ met: false, evidence: expect.stringContaining('99 of 100') });
});

test('research targets are reported next to the G8 criteria and never gated', () => {
  // 6 of 100 Tanglish targets are candidates but not answered, so recall is met and the target is not.
  const md = renderRelease(runs(l => l.category === 'tanglish' && index(l) < 6 ? { ...miss, candidates: [target] } : right(l), undefined, heldOut));
  expect(md).toMatch(/^\| Tanglish: candidate recall is at least 98\.0% \| Met \|/m);
  expect(md).toMatch(/^\| Tanglish \| 95\.0% \| 94\.0% \| 100 \| Not reached \|$/m);
  expect(md).toMatch(/^\| Typo \| 90\.0% \| 100\.0% \| 100 \| Reached \|$/m);
  expect(md).toMatch(/^\| Literary \| 85\.0% \| 100\.0% \| 1 \| Reached \|$/m);
  expect(md).toContain('does not sign off the release');
  const none = renderRelease(runs(right, undefined, heldOut.filter(l => l.category !== 'literary')));
  expect(none).toMatch(/^\| Literary \| 85\.0% \| — \| 0 \| Not measured \|$/m);
});

test('the exact criterion and its minimum count the same labels', () => {
  // An exact label without an accepted line measures nothing: it is no miss, and it does not fill the minimum.
  const hollow = (n: number) => [...heldOut, ...many(n, 'exact', i => ({ id: `hollow${i}`, accept: [] }))];
  const exact = (set: Label[]) => releaseCriteria(runs(right, undefined, set)).find(c => c.id === 'exact')!;
  expect(exact(hollow(1))).toMatchObject({ met: true, evidence: '40 of 40 at rank 1' });
  expect(exact(hollow(1).filter(l => l.id !== 'exact0'))).toMatchObject({ met: false, evidence: expect.stringContaining('39 of 40') });
});
