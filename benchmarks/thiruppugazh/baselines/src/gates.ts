/**
 * The measured criteria of gate G4 (phases.md T4.5) on the dev split and of gate
 * G8 on the held-out split, both on unseen, non-alias labels. A class counts only
 * the labels its metric measures, and below its C17 minimum it never meets a criterion.
 */
import type { Category, Split } from '@pg-tamil/harness/src/labels.ts';
import {
  candidateRecall, firstAcceptedRank, hitAtSamples, negativeFalseConfidentRate, negativeFalseConfidentSamples, splitByCategory,
} from '@pg-tamil/harness/src/metrics.ts';
import { compareRuns } from '@pg-tamil/harness/src/compare.ts';
import { DASH, pct, table } from '@pg-tamil/harness/src/report.ts';
import { filterRun, type RunResult } from '@pg-tamil/harness/src/run.ts';
import { wilson } from '@pg-tamil/harness/src/stats.ts';
import { MINIMA } from '@pg-tamil/label-tools/split';

type Limits = { split: Split; recall: number; falseConfident: number };
const G4: Limits = { split: 'dev', recall: 0.9, falseConfident: 0.1 };
const G8: Limits = { split: 'test', recall: 0.98, falseConfident: 0.05 };
/** Hit@5 goals of plan §6. Reported with G8, never gated. */
const RESEARCH_TARGETS: readonly [Category, string, number][] =
  [['tanglish', 'Tanglish', 0.95], ['typo', 'Typo', 0.9], ['literary', 'Literary', 0.85]];
/** G3 final needs at least 10 opening-line spellings from at least 5 readers. */
const OPENING = { spellings: 10, readers: 5 };

export type Criterion = { id: string; text: string; met: boolean; evidence: string };
/** One row of the reader submissions that G3 final measured. */
export type Spelling = { query: string; annotator: string };

/** Run `name` without its alias-served labels. */
function unseen(runs: readonly RunResult[], name: string): RunResult {
  const run = runs.find((r) => r.system === name);
  if (!run) throw new Error(`The gate criteria need run ${name}`);
  return filterRun(run, (o) => !o.label.alias_served);
}

/** The criteria that G4 and G8 share. `exact` comes last. */
function sharedCriteria(runs: readonly RunResult[], { split, recall, falseConfident }: Limits): Criterion[] {
  const [c, d] = [unseen(runs, 'C'), unseen(runs, 'D')];
  const byCategory = splitByCategory(d);

  function criterion(
    id: string, text: string, category: keyof typeof MINIMA, measure: (run: RunResult) => [met: boolean, evidence: string],
  ): Criterion {
    const run = byCategory.get(category) ?? { system: 'D', outcomes: [] };
    const n = (category === 'negative' ? negativeFalseConfidentSamples(run) : hitAtSamples(run, 1)).length;
    const need = MINIMA[category][split];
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
      `${category}-recall`, `${name}: candidate recall is at least ${pct(recall)}%`, category, (run) => {
        const value = candidateRecall(run);
        return [value >= recall, `${pct(value)}%`];
      })),
    criterion('negative-rate', `Negative false-confident rate is at most ${pct(falseConfident)}%`, 'negative', (run) => {
      const value = negativeFalseConfidentRate(run);
      const samples = negativeFalseConfidentSamples(run);
      const [, upper] = wilson(samples.filter((s) => s.value === 1).length, samples.length);
      return [value <= falseConfident, `${pct(value)}%, Wilson upper bound ${pct(upper)}%`];
    }),
    criterion('exact', 'Exact Tamil Hit@1 is 100%', 'exact', (run) => {
      const first = run.outcomes.filter((o) => firstAcceptedRank(o) === 1).length;
      return [first === run.outcomes.length, `${first} of ${run.outcomes.length} at rank 1`];
    }),
  ];
}

/** Needs runs C and D. Without `spellings` the opening-line criterion cannot be met. */
export function gateCriteria(runs: readonly RunResult[], spellings?: readonly Spelling[]): Criterion[] {
  const shared = sharedCriteria(runs, G4);
  const opening = openingCriterion(splitByCategory(unseen(runs, 'D')).get('tanglish'), spellings);
  return [...shared.slice(0, -1), opening, shared.at(-1)!];
}

/** G8 on the held-out split. Needs runs C and D. The opening-line spellings are always in dev. */
export const releaseCriteria = (runs: readonly RunResult[]): Criterion[] => sharedCriteria(runs, G8);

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

const criteriaTable = (criteria: readonly Criterion[]) =>
  table(['Criterion', 'Result', 'Evidence'], criteria.map((c) => [c.text, c.met ? 'Met' : 'Not met', c.evidence]));

export function renderGate(runs: readonly RunResult[], spellings?: readonly Spelling[]): string {
  return [
    '## G4 criteria',
    'Measured on unseen, non-alias labels of the dev split. This table does not decide the gate. The advisor and the project owner do.',
    criteriaTable(gateCriteria(runs, spellings)),
  ].join('\n\n');
}

/** The G8 section of a final report: the gated criteria, then the research targets. */
export function renderRelease(runs: readonly RunResult[]): string {
  const byCategory = splitByCategory(unseen(runs, 'D'));
  return [
    '## G8 criteria',
    'Measured on unseen, non-alias labels of the held-out split. This table does not sign off the release. The advisor and the project owner do.',
    criteriaTable(releaseCriteria(runs)),
    '### Research targets',
    'Hit@5 of run D on the same labels. These are goals and do not affect the gate.',
    table(['Class', 'Target', 'Measured', 'n', 'Result'], RESEARCH_TARGETS.map(([category, name, goal]) => {
      const samples = hitAtSamples(byCategory.get(category) ?? { system: 'D', outcomes: [] }, 5);
      if (samples.length === 0) return [name, `${pct(goal)}%`, DASH, '0', 'Not measured'];
      const value = samples.reduce((sum, s) => sum + s.value, 0) / samples.length;
      return [name, `${pct(goal)}%`, `${pct(value)}%`, String(samples.length), value >= goal ? 'Reached' : 'Not reached'];
    })),
  ].join('\n\n');
}
