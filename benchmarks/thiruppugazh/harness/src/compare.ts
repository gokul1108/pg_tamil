/** Paired comparison of two systems over the same labels (phases.md T4.5, T5.4). */
import type { Category } from './labels.ts';
import {
  crossLineHitAtSamples,
  hitAtSamples,
  mrr,
  negativeFalseConfidentSamples,
  songHitAtSamples,
  splitByCategory,
  type Sample,
} from './metrics.ts';
import { BOOTSTRAP, pct, table } from './report.ts';
import type { RunResult } from './run.ts';
import { discordantPairs, mcnemarExact, pairedBootstrapDiff, type Interval } from './stats.ts';

type Metric = { name: string; samples: (run: RunResult) => Sample[] };
const HIT_5: Metric = { name: 'Hit@5', samples: (r) => hitAtSamples(r, 5) };
const HIT_1: Metric = { name: 'Hit@1', samples: (r) => hitAtSamples(r, 1) };
const SONG_HIT_5: Metric = { name: 'Song Hit@5', samples: (r) => songHitAtSamples(r, 5) };
const CROSS_LINE_HIT_5: Metric = { name: 'Cross-line Hit@5', samples: (r) => crossLineHitAtSamples(r, 5) };
const FALSE_CONFIDENT: Metric = { name: 'False-confident rate', samples: negativeFalseConfidentSamples };

/** The 0/1 metrics compared for a category. The first one ranks the baselines. */
function metricsFor(category: Category): Metric[] {
  if (category === 'negative') return [FALSE_CONFIDENT];
  if (category === 'cross_line') return [CROSS_LINE_HIT_5, SONG_HIT_5];
  return [HIT_5, HIT_1];
}

const mean = (samples: readonly Sample[]) => samples.reduce((s, x) => s + x.value, 0) / samples.length;

export type Comparison = {
  metric: string;
  n: number;
  /** Rates of the two systems, and the clustered bootstrap of a − b. */
  a: number;
  b: number;
  diff: Interval;
  /** Labels with the outcome in one system only. */
  onlyA: number;
  onlyB: number;
  /** Exact two-sided McNemar p-value. */
  p: number;
};

/** Compares `a` with `b` on one category. Metrics that apply to no label are left out. */
export function compareRuns(a: RunResult, b: RunResult, category: Category): Comparison[] {
  const subA = splitByCategory(a).get(category)?.outcomes ?? [];
  const subB = splitByCategory(b).get(category)?.outcomes ?? [];
  if (subA.length !== subB.length || subA.some((o, i) => o.label.id !== subB[i]!.label.id)) {
    throw new Error(`${a.system} and ${b.system} were not run over the same labels`);
  }
  return metricsFor(category).flatMap(({ name, samples }) => {
    const sa = samples({ system: a.system, outcomes: subA });
    const sb = samples({ system: b.system, outcomes: subB });
    if (sa.length === 0) return [];
    const values = [sa, sb].map((s) => s.map((x) => x.value)) as [number[], number[]];
    const pairs = discordantPairs(values[0].map(Boolean), values[1].map(Boolean));
    return [{
      metric: name,
      n: sa.length,
      a: mean(sa),
      b: mean(sb),
      diff: pairedBootstrapDiff(...values, sa.map((s) => s.cluster), BOOTSTRAP),
      onlyA: pairs.b,
      onlyB: pairs.c,
      p: mcnemarExact(pairs.b, pairs.c),
    }];
  });
}

/**
 * The best of `baselines` on a category's first metric: the highest rate, or the
 * lowest for negative labels. MRR breaks ties, then the earlier run wins.
 */
export function strongestBaseline(baselines: readonly RunResult[], category: Category): RunResult | undefined {
  const { samples } = metricsFor(category)[0]!;
  const sign = category === 'negative' ? -1 : 1;
  let best: { run: RunResult; rate: number; mrr: number } | undefined;
  for (const run of baselines) {
    const sub = splitByCategory(run).get(category);
    const s = sub ? samples(sub) : [];
    if (s.length === 0) continue;
    const next = { run, rate: sign * mean(s), mrr: mrr(sub!) };
    if (!best || next.rate > best.rate || (next.rate === best.rate && next.mrr > best.mrr)) best = next;
  }
  return best?.run;
}

const signed = (x: number) => `${x < 0 ? '−' : '+'}${pct(Math.abs(x))}`;

/** A table of `[a, b, category]` comparisons, in percentage points. */
export function renderComparison(pairs: readonly [RunResult, RunResult, Category][]): string {
  return table(
    ['Category', 'Metric', 'Pair', 'n', 'First', 'Second', 'Difference in points [95% CI]', 'First only / second only', 'McNemar p'],
    pairs.flatMap(([a, b, category]) => compareRuns(a, b, category).map((c) => [
      category, c.metric, `${a.system} − ${b.system}`, String(c.n), `${pct(c.a)}%`, `${pct(c.b)}%`,
      `${signed(c.diff.estimate)} [${signed(c.diff.lo)}, ${signed(c.diff.hi)}]`,
      `${c.onlyA} / ${c.onlyB}`, c.p < 0.0001 ? '<0.0001' : c.p.toFixed(4),
    ])),
  );
}
