/**
 * The measured criteria of gate G4 (phases.md T4.5), on unseen, non-alias
 * labels of the dev split. A class counts only the labels its metric measures,
 * and below its C17 minimum it never meets a criterion.
 */
import {
  candidateRecall, firstAcceptedRank, hitAtSamples, negativeFalseConfidentRate, negativeFalseConfidentSamples, splitByCategory,
} from '@pg-tamil/harness/src/metrics.ts';
import { compareRuns } from '@pg-tamil/harness/src/compare.ts';
import { pct, table } from '@pg-tamil/harness/src/report.ts';
import { filterRun, type RunResult } from '@pg-tamil/harness/src/run.ts';
import { wilson } from '@pg-tamil/harness/src/stats.ts';
import { MINIMA } from '@pg-tamil/label-tools/split';

const RECALL = 0.9;
const FALSE_CONFIDENT = 0.1;
/** G3 final needs at least 10 opening-line spellings from at least 5 readers. */
const OPENING = { spellings: 10, readers: 5 };

export type Criterion = { id: string; text: string; met: boolean; evidence: string };
/** One row of the reader submissions that G3 final measured. */
export type Spelling = { query: string; annotator: string };

/** Needs runs C and D. Without `spellings` the opening-line criterion cannot be met. */
export function gateCriteria(runs: readonly RunResult[], spellings?: readonly Spelling[]): Criterion[] {
  const [c, d] = ['C', 'D'].map((name) => {
    const run = runs.find((r) => r.system === name);
    if (!run) throw new Error(`G4 criteria need run ${name}`);
    return filterRun(run, (o) => !o.label.alias_served);
  }) as [RunResult, RunResult];
  const byCategory = splitByCategory(d);

  function criterion(
    id: string, text: string, category: keyof typeof MINIMA, measure: (run: RunResult) => [met: boolean, evidence: string],
  ): Criterion {
    const run = byCategory.get(category) ?? { system: 'D', outcomes: [] };
    const n = (category === 'negative' ? negativeFalseConfidentSamples(run) : hitAtSamples(run, 1)).length;
    const need = MINIMA[category].dev;
    const [met, evidence] = n > 0 ? measure(run) : [false, 'nothing measured'];
    return n < need
      ? { id, text, met: false, evidence: `Too few measured labels: ${n} of ${need}. Result: ${evidence}` }
      : { id, text, met, evidence };
  }

  const classes = [['tanglish', 'Tanglish'], ['typo', 'Typo']] as const;
  return [
    ...classes.map(([category, name]) => criterion(
      `${category}-gain`, `${name}: the lower bound of D − C Hit@5 is above 0`, category, () => {
        const { estimate, lo, hi } = compareRuns(d, c, category).find((r) => r.metric === 'Hit@5')!.diff;
        return [lo > 0, `${pct(estimate)} points [${pct(lo)}, ${pct(hi)}]`];
      })),
    ...classes.map(([category, name]) => criterion(
      `${category}-recall`, `${name}: candidate recall is at least ${pct(RECALL)}%`, category, (run) => {
        const value = candidateRecall(run);
        return [value >= RECALL, `${pct(value)}%`];
      })),
    criterion('negative-rate', `Negative false-confident rate is at most ${pct(FALSE_CONFIDENT)}%`, 'negative', (run) => {
      const value = negativeFalseConfidentRate(run);
      const samples = negativeFalseConfidentSamples(run);
      const [, upper] = wilson(samples.filter((s) => s.value === 1).length, samples.length);
      return [value <= FALSE_CONFIDENT, `${pct(value)}%, Wilson upper bound ${pct(upper)}%`];
    }),
    openingCriterion(byCategory.get('tanglish'), spellings),
    criterion('exact', 'Exact Tamil Hit@1 is 100%', 'exact', (run) => {
      const first = run.outcomes.filter((o) => firstAcceptedRank(o) === 1).length;
      return [first === run.outcomes.length, `${first} of ${run.outcomes.length} at rank 1`];
    }),
  ];
}

/** Every G3 submission must have an unseen label whose first answer is song 6, line 1 itself. */
function openingCriterion(tanglish: RunResult | undefined, spellings: readonly Spelling[] | undefined): Criterion {
  const base = { id: 'opening', text: 'Every opening-line spelling from G3 final reaches Hit@1' };
  if (!spellings) return { ...base, met: false, evidence: 'No G3 reader submissions given (--g3)' };
  const first = new Set(tanglish?.outcomes.flatMap(({ label, result }) => {
    const top = result.status === 'ok' ? result.lines[0] : undefined;
    return top?.song_number === '6' && top.line_no === 1 ? [label.query] : [];
  }));
  const hits = spellings.filter((s) => first.has(s.query)).length;
  const readers = new Set(spellings.map((s) => s.annotator.trim())).size;
  const enough = spellings.length >= OPENING.spellings && readers >= OPENING.readers;
  return {
    ...base, met: enough && hits === spellings.length,
    evidence: `${enough ? '' : `Needs at least ${OPENING.spellings} spellings from ${OPENING.readers} readers. `}${hits} of ${spellings.length} G3 spellings at rank 1, from ${readers} readers`,
  };
}

export function renderGate(runs: readonly RunResult[], spellings?: readonly Spelling[]): string {
  return [
    '## G4 criteria',
    'Measured on unseen, non-alias labels of the dev split. This table does not decide the gate. The advisor and the project owner do.',
    table(['Criterion', 'Result', 'Evidence'],
      gateCriteria(runs, spellings).map((c) => [c.text, c.met ? 'Met' : 'Not met', c.evidence])),
  ].join('\n\n');
}
