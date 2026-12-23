/**
 * The full benchmark report (phases.md T5.4): every run per category, paired
 * tests against the strongest baseline, alias-served and unseen labels apart,
 * and the labels that got worse since the previous report.
 *
 * `fullReport` is pure. Next to the Markdown it returns the per-label numbers
 * that the next report compares itself with. Those hold label ids and hashes,
 * never query or lyric text.
 */
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { renderComparison, strongestBaseline } from './compare.ts';
import { CATEGORIES, SPLITS, type Category, type Label, type Split } from './labels.ts';
import {
  ambiguousRecallAt5Samples,
  candidateRecallSamples,
  crossLineHitAtSamples,
  hitAtSamples,
  mrrSamples,
  negativeFalseConfidentSamples,
  songHitAtSamples,
  type Sample,
} from './metrics.ts';
import { BOOTSTRAP, categorySection, pct, presentCategories, table } from './report.ts';
import { filterRun, type RunResult } from './run.ts';

const EnvironmentSchema = z.object({
  generated_at: z.iso.datetime(),
  hardware: z.object({ cpu: z.string(), cores: z.number(), memory_gib: z.number(), platform: z.string() }),
  node: z.string(),
  postgres: z.string(),
  locale_gate: z.record(z.string(), z.unknown()),
  corpus: z.object({ code: z.string(), revision: z.string(), manifest_sha256: z.string(), songs_sha256: z.string() }),
  labels_sha256: z.string(),
  aliases: z.object({ approved: z.number(), sha256: z.string() }),
  bundle_sha256: z.string(),
  /** The compiled core that runs D and E search with. */
  core_wasm_sha256: z.string(),
  /** `dirty` is true when tracked files differed from `sha`. */
  git: z.object({ sha: z.string(), dirty: z.boolean() }),
  /** Only in a report on the held-out split: who allowed it, and the frozen files it used. */
  final: z.object({
    authorization: z.string(),
    labels_file_sha256: z.string(),
    aliases_file_sha256: z.string(),
    earlier_runs: z.number(),
  }).optional(),
});
export type Environment = z.infer<typeof EnvironmentSchema>;

const ReportDataSchema = z.object({
  schema: z.literal(1),
  split: z.enum(SPLITS),
  environment: EnvironmentSchema,
  systems: z.array(z.object({
    system: z.string(),
    labels: z.array(z.object({
      id: z.string(),
      category: z.enum(CATEGORIES),
      /** Hash of the whole label, so an edited label is not compared. */
      sha256: z.string(),
      measures: z.record(z.string(), z.number()),
    })),
  })),
});
export type ReportData = z.infer<typeof ReportDataSchema>;

const LOWER_IS_BETTER = 'False-confident rate';
const MEASURES: Record<string, (run: RunResult) => Sample[]> = {
  'Hit@1': (r) => hitAtSamples(r, 1),
  'Hit@5': (r) => hitAtSamples(r, 5),
  MRR: mrrSamples,
  'Song Hit@5': (r) => songHitAtSamples(r, 5),
  'Cross-line Hit@5': (r) => crossLineHitAtSamples(r, 5),
  'Candidate recall': candidateRecallSamples,
  'Recall@5': ambiguousRecallAt5Samples,
  [LOWER_IS_BETTER]: negativeFalseConfidentSamples,
};

const labelHash = (label: Label) => createHash('sha256').update(JSON.stringify(label)).digest('hex');
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function perLabel(run: RunResult): ReportData['systems'][number] {
  return {
    system: run.system,
    labels: run.outcomes.map((outcome) => {
      const one = { system: run.system, outcomes: [outcome] };
      const measures: Record<string, number> = {};
      for (const [name, samples] of Object.entries(MEASURES)) {
        const values = samples(one).map((s) => s.value);
        if (values.length > 0) measures[name] = mean(values);
      }
      return { id: outcome.label.id, category: outcome.label.category, sha256: labelHash(outcome.label), measures };
    }),
  };
}

function regressions(current: ReportData, previous: ReportData | undefined): string {
  if (!previous) return 'No previous report for this split.';
  const parts = [`Compared with the report of ${previous.environment.generated_at} at \`${previous.environment.git.sha}\`.`];
  if (previous.environment.corpus.songs_sha256 !== current.environment.corpus.songs_sha256) {
    parts.push('The corpus changed between the two reports, so differences are not only due to the code.');
  }
  const rows: string[][] = [];
  const notes: string[] = [];
  for (const { system, labels } of current.systems) {
    const before = new Map(previous.systems.find((s) => s.system === system)?.labels.map((l) => [l.id, l]));
    const shared = labels.flatMap((now) => {
      const old = before.get(now.id);
      return old?.sha256 === now.sha256 ? [{ now, old }] : [];
    });
    notes.push(`${system} ${shared.length} of ${labels.length} labels`);
    for (const category of CATEGORIES) {
      for (const measure of Object.keys(MEASURES)) {
        const pairs = shared.flatMap(({ now, old }) => {
          const [a, b] = [old.measures[measure], now.measures[measure]];
          return now.category === category && a !== undefined && b !== undefined ? [{ id: now.id, a, b }] : [];
        });
        const worse = pairs.filter(({ a, b }) => (measure === LOWER_IS_BETTER ? b > a : b < a));
        if (worse.length === 0) continue;
        const show = (x: number) => (measure === 'MRR' ? x.toFixed(3) : `${pct(x)}%`);
        rows.push([system, category, measure, String(pairs.length), show(mean(pairs.map((p) => p.a))),
          show(mean(pairs.map((p) => p.b))), worse.map((p) => p.id).join(', ')]);
      }
    }
  }
  parts.push(`Unchanged labels compared: ${notes.join(', ')}.`);
  parts.push(rows.length === 0
    ? 'No label got worse.'
    : `A row appears when at least one label got worse, even if the average improved. Candidate recall is averaged per label here.\n\n${
      table(['System', 'Category', 'Measure', 'n', 'Previous', 'Current', 'Labels that got worse'], rows)}`);
  return parts.join('\n\n');
}

function tables(runs: readonly RunResult[], heading: string): string[] {
  return presentCategories(runs).flatMap((c) => [`${heading} ${c}`, categorySection(c, runs, 'clustered')]);
}

/** Paired tests of every pg_tamil run (D, E) against the strongest of A–C. */
function pairedTests(runs: readonly RunResult[]): string {
  const isBaseline = (r: RunResult) => ['A', 'B', 'C'].includes(r.system);
  const baselines = runs.filter(isBaseline);
  const pairs = presentCategories(runs).flatMap((category): [RunResult, RunResult, Category][] => {
    const best = strongestBaseline(baselines, category);
    return best ? runs.filter((r) => !isBaseline(r)).map((r) => [r, best, category]) : [];
  });
  return pairs.length > 0 ? renderComparison(pairs) : 'No comparable runs.';
}

export type FullReport = { markdown: string; data: ReportData };

/** `sections` are Markdown sections of the caller, such as a gate table. They come first. */
export function fullReport({ runs, split, environment, previous, sections = [] }: {
  runs: readonly RunResult[]; split: Split; environment: Environment; previous?: ReportData; sections?: readonly string[];
}): FullReport {
  const data: ReportData = { schema: 1, split, environment, systems: runs.map(perLabel) };
  const unseen = runs.map((r) => filterRun(r, (o) => !o.label.alias_served));
  const served = runs.map((r) => filterRun(r, (o) => o.label.alias_served));
  const any = (group: readonly RunResult[]) => group.some((r) => r.outcomes.length > 0);
  const markdown = [
    '# Thiruppugazh full benchmark report',
    `Split: ${split}. Systems: ${runs.map((r) => r.system).join(', ')}.`,
    `Intervals are 95%. They come from a percentile bootstrap that resamples song families (${BOOTSTRAP.iters} iterations, mulberry32 seed ${BOOTSTRAP.seed}). The false-confident rate uses a Wilson interval, because each negative query is its own family. A clustered interval has zero width when every family gives the same result, which does not mean the rate is certain.`,
    ...sections,
    '## Environment',
    JSON.stringify(environment, null, 2).split('\n').map((line) => '    ' + line).join('\n'),
    '## Unseen queries',
    ...(any(unseen) ? tables(unseen, '###') : ['No unseen labels in this split.']),
    '### Paired tests against the strongest baseline',
    'The strongest baseline is the best of A–C in each category on the first metric listed. For negative queries, that is the lowest false-confident rate.',
    pairedTests(unseen),
    '## Alias-served queries',
    ...(any(served)
      ? [...(environment.aliases.approved === 0 ? ['The evaluated database had no approved aliases, so these queries ran without alias help.'] : []),
        ...tables(served, '###')]
      : ['No alias-served labels in this split.']),
    '## Regressions',
    regressions(data, previous),
  ].join('\n\n') + '\n';
  return { markdown, data };
}

/**
 * Writes the Markdown to `path` and its data beside it as `.json`. Both files are
 * completed elsewhere first and then linked into place, which never overwrites.
 * The data goes last, so a report that `latestReport` can find is always whole.
 */
export async function writeFullReport({ markdown, data }: FullReport, path: string): Promise<void> {
  if (!path.endsWith('.md')) throw new Error('A full report path ends in .md');
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const staging = await mkdtemp(join(dir, '.staging-'));
  try {
    await writeFile(join(staging, 'md'), markdown);
    await writeFile(join(staging, 'json'), JSON.stringify(data, null, 1) + '\n');
    await link(join(staging, 'md'), path);
    try {
      await link(join(staging, 'json'), path.replace(/md$/, 'json'));
    } catch (error) {
      await rm(path);
      throw error;
    }
  } finally {
    await rm(staging, { recursive: true });
  }
}

/** The names of every `full-<split>-<UTC time>.json` in `dir`, oldest first. */
async function reportNames(dir: string, split: Split): Promise<string[]> {
  const names = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  const pattern = new RegExp(`^full-${split}-\\d{8}T\\d{6}Z\\.json$`);
  return names.filter((n) => pattern.test(n)).sort();
}

async function readReport(dir: string, name: string, split: Split): Promise<ReportData> {
  const data = ReportDataSchema.parse(JSON.parse(await readFile(join(dir, name), 'utf8')));
  if (data.split !== split) throw new Error(`${name} holds data of split ${data.split}`);
  return data;
}

/** Every report on `split` in `dir`, oldest first. */
export async function readReports(dir: string, split: Split): Promise<ReportData[]> {
  return Promise.all((await reportNames(dir, split)).map((name) => readReport(dir, name, split)));
}

/** The newest report on `split` in `dir`. */
export async function latestReport(dir: string, split: Split): Promise<ReportData | undefined> {
  const name = (await reportNames(dir, split)).at(-1);
  return name === undefined ? undefined : readReport(dir, name, split);
}
