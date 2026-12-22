/**
 * The measured criteria of gates G4 (dev split) and G8 (held-out split), from
 * phases.md T4.5 and Gate G8. They cover unseen, non-alias labels only.
 */
import type { Category } from '@pg-tamil/harness/src/labels.ts';
import {
  candidateRecall, hitAtSamples, negativeFalseConfidentRate, negativeFalseConfidentSamples, splitByCategory,
} from '@pg-tamil/harness/src/metrics.ts';
import { compareRuns } from '@pg-tamil/harness/src/compare.ts';
import { pct, table } from '@pg-tamil/harness/src/report.ts';
import { filterRun, type RunResult } from '@pg-tamil/harness/src/run.ts';
import { wilson } from '@pg-tamil/harness/src/stats.ts';
import { MINIMA } from '@pg-tamil/label-tools/split';

export type Gate = 'G4' | 'G8';
const RULES = {
  G4: { split: 'dev', recall: 0.9, falseConfident: 0.1 },
  G8: { split: 'test', recall: 0.98, falseConfident: 0.05 },
} as const;
/** G3 final asks for at least 10 opening-line spellings from at least 5 readers. */
const OPENING = { spellings: 10, readers: 5 };

export type Criterion = { id: string; text: string; met: boolean; evidence: string };

/** Needs runs C and D. A class below its C17 minimum never meets a criterion. */
export function gateCriteria(gate: Gate, runs: readonly RunResult[]): Criterion[] {
  const { split, recall, falseConfident } = RULES[gate];
  const [c, d] = ['C', 'D'].map((name) => {
    const run = runs.find((r) => r.system === name);
    if (!run) throw new Error(`${gate} criteria need run ${name}`);
    return filterRun(run, (o) => !o.label.alias_served);
  }) as [RunResult, RunResult];
  const byCategory = splitByCategory(d);
  const only = (category: Category): RunResult => byCategory.get(category) ?? { system: 'D', outcomes: [] };

  function criterion(id: string, text: string, category: keyof typeof MINIMA, measure: () => [boolean, string]): Criterion {
    const n = only(category).outcomes.length;
    const need = MINIMA[category][split];
    const [met, evidence] = n > 0 ? measure() : [false, 'nothing measured'];
    return n < need
      ? { id, text, met: false, evidence: `Too few labels: ${n} of ${need}. Measured: ${evidence}` }
      : { id, text, met, evidence };
  }

  const gains = (['tanglish', 'typo'] as const).map((category) => criterion(
    `${category}-gain`, `${category === 'tanglish' ? 'Tanglish' : 'Typo'}: the lower bound of D − C Hit@5 is above 0`, category, () => {
      const hit5 = compareRuns(d, c, category).find((r) => r.metric === 'Hit@5');
      if (!hit5) return [false, 'no label has an accepted line'];
      const { estimate, lo, hi } = hit5.diff;
      return [lo > 0, `${pct(estimate)} points [${pct(lo)}, ${pct(hi)}]`];
    }));
  const recalls = (['tanglish', 'typo'] as const).map((category) => criterion(
    `${category}-recall`, `${category === 'tanglish' ? 'Tanglish' : 'Typo'}: candidate recall is at least ${pct(recall)}%`, category, () => {
      const value = candidateRecall(only(category));
      return [value >= recall, `${pct(value)}%`];
    }));
  const negative = criterion('negative-rate', `Negative false-confident rate is at most ${pct(falseConfident)}%`, 'negative', () => {
    const value = negativeFalseConfidentRate(only('negative'));
    const samples = negativeFalseConfidentSamples(only('negative'));
    const [, upper] = wilson(samples.filter((s) => s.value === 1).length, samples.length);
    return [value <= falseConfident, `${pct(value)}%, Wilson upper bound ${pct(upper)}%`];
  });
  const perfect = (run: RunResult): [boolean, string] => {
    const samples = hitAtSamples(run, 1);
    const hits = samples.filter((s) => s.value === 1).length;
    return [samples.length > 0 && hits === samples.length && hits === run.outcomes.length, `${hits} of ${run.outcomes.length} at rank 1`];
  };
  const exact = criterion('exact', 'Exact Tamil Hit@1 is 100%', 'exact', () => perfect(only('exact')));
  if (gate === 'G8') return [...gains, ...recalls, negative, exact];

  const opening = filterRun(only('tanglish'), ({ label }) =>
    label.accept.some((a) => a.song_number === '6' && a.line_no === 1));
  const readers = new Set(opening.outcomes.map((o) => o.label.annotator)).size;
  const [allFirst, ranks] = perfect(opening);
  const enough = opening.outcomes.length >= OPENING.spellings && readers >= OPENING.readers;
  return [...gains, ...recalls, negative, {
    id: 'opening', text: 'Every opening-line spelling reaches Hit@1', met: enough && allFirst,
    evidence: `${enough ? '' : `Needs at least ${OPENING.spellings} spellings from ${OPENING.readers} readers. `}${ranks}, from ${readers} readers`,
  }, exact];
}

export function renderGate(gate: Gate, runs: readonly RunResult[]): string {
  return [
    `## ${gate} criteria`,
    `Measured on unseen, non-alias labels of the ${RULES[gate].split} split. This table does not decide the gate. The advisor and the project owner do.`,
    table(['Criterion', 'Result', 'Evidence'],
      gateCriteria(gate, runs).map((c) => [c.text, c.met ? 'Met' : 'Not met', c.evidence])),
  ].join('\n\n');
}
