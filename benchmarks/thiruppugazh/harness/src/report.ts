/** Markdown report with per-category tables and 95% confidence intervals. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CATEGORIES, type Category } from './labels.ts';
import {
  ambiguousRecallAt5Samples,
  candidateRecallSamples,
  crossLineHitAtSamples,
  hitAtSamples,
  mrrSamples,
  negativeFalseConfidentSamples,
  songHitAtSamples,
  splitByCategory,
  type Sample,
} from './metrics.ts';
import type { RunResult } from './run.ts';
import { clusteredBootstrap, wilson, type BootstrapOptions } from './stats.ts';

export const BOOTSTRAP: Required<BootstrapOptions> = { iters: 10000, seed: 42, alpha: 0.05 };
export const DASH = '—';

export const pct = (x: number) => (x * 100).toFixed(1);

/** A 0/1 metric as `p% [lo, hi]` with a Wilson interval. */
function proportionCell(samples: readonly Sample[]): string {
  if (samples.length === 0) return DASH;
  const successes = samples.reduce((s, x) => s + x.value, 0);
  const [lo, hi] = wilson(successes, samples.length);
  return `${pct(successes / samples.length)}% [${pct(lo)}, ${pct(hi)}]`;
}

/** A mean as `value [lo, hi]` with a song-family-clustered bootstrap interval. */
function bootstrapCell(samples: readonly Sample[], asPercent: boolean): string {
  if (samples.length === 0) return DASH;
  const r = clusteredBootstrap(
    samples.map((s) => s.value),
    samples.map((s) => s.cluster),
    BOOTSTRAP,
  );
  const f = asPercent ? pct : (x: number) => x.toFixed(3);
  return `${f(r.estimate)}${asPercent ? '%' : ''} [${f(r.lo)}, ${f(r.hi)}]`;
}

export function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

/**
 * One category's table. `hitInterval` picks the interval for the hit rates. The
 * negative rate always uses Wilson, since every negative label is its own family.
 */
export function categorySection(
  cat: Category,
  runs: readonly RunResult[],
  hitInterval: 'wilson' | 'clustered' = 'wilson',
): string {
  const hitCell = (s: readonly Sample[]) => (hitInterval === 'wilson' ? proportionCell(s) : bootstrapCell(s, true));
  const subs = runs.map((r) => ({ system: r.system, run: splitByCategory(r).get(cat) }));
  if (cat === 'negative') {
    const rows = subs.map(({ system, run }) => {
      const s = run ? negativeFalseConfidentSamples(run) : [];
      return [system, String(s.length), proportionCell(s)];
    });
    return table(['System', 'n', 'False-confident rate'], rows);
  }
  const header = ['System', 'n', 'Hit@1', 'Hit@5', 'MRR', 'Song Hit@5', 'Candidate recall'];
  if (cat === 'ambiguous') header.push('Recall@5');
  if (cat === 'cross_line') header.push('Cross-line Hit@5');
  const rows = subs.map(({ system, run }) => {
    if (!run) return [system, '0', ...header.slice(2).map(() => DASH)];
    const row = [
      system,
      String(run.outcomes.length),
      hitCell(hitAtSamples(run, 1)),
      hitCell(hitAtSamples(run, 5)),
      bootstrapCell(mrrSamples(run), false),
      hitCell(songHitAtSamples(run, 5)),
      bootstrapCell(candidateRecallSamples(run), true),
    ];
    if (cat === 'ambiguous') row.push(bootstrapCell(ambiguousRecallAt5Samples(run), true));
    if (cat === 'cross_line') row.push(hitCell(crossLineHitAtSamples(run, 5)));
    return row;
  });
  return table(header, rows);
}

/** Categories with at least one label in any run, in C17 order. */
export function presentCategories(runs: readonly RunResult[]): Category[] {
  return CATEGORIES.filter((c) => runs.some((r) => r.outcomes.some((o) => o.label.category === c)));
}

/** Renders the report. Output depends only on the runs (no clock, fixed seed). */
export function renderReport(runs: readonly RunResult[]): string {
  const present = presentCategories(runs);
  const parts = [
    '# Thiruppugazh benchmark report',
    '',
    `Systems: ${runs.map((r) => r.system).join(', ')}.`,
    '',
    'Intervals are 95%. Hit@k, Song Hit@5 and the false-confident rate use Wilson score intervals.',
    `MRR, candidate recall and ambiguous Recall@5 use a percentile bootstrap that resamples song families (${BOOTSTRAP.iters} iterations, mulberry32 seed ${BOOTSTRAP.seed}).`,
    'A negative query is false-confident when the system answers with status `ok`. A `no_confident_match` answer is a miss for positive queries.',
  ];
  for (const cat of present) parts.push('', `## ${cat}`, '', categorySection(cat, runs));
  return parts.join('\n') + '\n';
}

/** Writes `renderReport(runs)` to `path`, creating parent directories. */
export async function writeReport(runs: readonly RunResult[], path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, renderReport(runs), 'utf8');
}
