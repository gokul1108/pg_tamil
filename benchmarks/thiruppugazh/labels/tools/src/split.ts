import { createHash } from 'node:crypto';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CATEGORIES,
  DEFAULT_LABELS_DIR,
  isEvaluationEligible,
  labelsPath,
  loadLabels,
  type Category,
  type Label,
  type Split,
} from '@pg-tamil/harness/src/labels.ts';
import { parseManifest } from '@pg-tamil/importer/source';
import { canonicalJsonl } from './fromCsv.ts';
import { validateLabels } from './validate.ts';

// Song-family split (phases.md Q.4, contracts.md C17, CR-10).
//
// Only evaluation-eligible labels (approved, with two votes) are split or
// counted. Whole song families go to one split: family 6 always to dev, and
// round(40%) of all families to test, chosen by a seeded shuffle. Seeds are
// tried in order from the first seed (42) for 100 seeds (42..141); the first
// seed whose split meets every C17 minimum is used and recorded.

export const FIRST_SEED = 42;
export const SEED_ATTEMPTS = 100;
export const PINNED_FAMILY = '6';

/** C17 split minima, per class. */
export const MINIMA = {
  tanglish: { dev: 150, test: 100 },
  typo: { dev: 120, test: 100 },
  negative: { dev: 100, test: 80 },
  exact: { dev: 50, test: 40 },
} as const satisfies Partial<Record<Category, Record<Split, number>>>;

export type Shortfall = { category: Category; split: Split; have: number; need: number };
export type Counts = Record<Split, Record<Category, number>>;

/** Mulberry32: a small, deterministic 32-bit PRNG. Never Math.random. */
export function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** A uniform integer in [0, n), by rejection sampling so no index is favoured. */
function below(next: () => number, n: number): number {
  const limit = 2 ** 32 - (2 ** 32 % n);
  for (;;) {
    const x = next();
    if (x < limit) return x % n;
  }
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Assigns each family to a split. The result depends only on the set of
 * families and the seed: families are sorted, the movable ones (all but
 * family 6) are shuffled with Fisher–Yates, and the first round(2n/5) of n
 * families go to test.
 */
export function assignFamilies(families: Iterable<string>, seed: number): Map<string, Split> {
  const all = [...new Set(families)].sort(byCodeUnit);
  const movable = all.filter(family => family !== PINNED_FAMILY);
  const next = prng(seed);
  for (let i = movable.length - 1; i > 0; i--) {
    const j = below(next, i + 1);
    [movable[i], movable[j]] = [movable[j]!, movable[i]!];
  }
  // round(2n / 5), halves rounded up, in integers.
  const testCount = Math.min(movable.length, Math.floor((4 * all.length + 5) / 10));
  const test = new Set(movable.slice(0, testCount));
  return new Map(all.map(family => [family, test.has(family) ? 'test' : 'dev']));
}

function countByClass(dev: readonly Label[], test: readonly Label[]): Counts {
  const empty = () => Object.fromEntries(CATEGORIES.map(category => [category, 0])) as Record<Category, number>;
  const counts: Counts = { dev: empty(), test: empty() };
  for (const label of dev) counts.dev[label.category]++;
  for (const label of test) counts.test[label.category]++;
  return counts;
}

function shortfallsOf(counts: Counts): Shortfall[] {
  const shortfalls: Shortfall[] = [];
  for (const [category, minimum] of Object.entries(MINIMA) as [Category, Record<Split, number>][]) {
    for (const split of ['dev', 'test'] as const) {
      const have = counts[split][category];
      if (have < minimum[split]) shortfalls.push({ category, split, have, need: minimum[split] });
    }
  }
  return shortfalls;
}

export type SeedEvaluation = {
  seed: number;
  dev: Label[];
  test: Label[];
  families: Record<Split, number>;
  counts: Counts;
  shortfalls: Shortfall[];
};

/** Splits the eligible labels with one seed and checks the C17 minima. */
export function evaluateSeed(labels: readonly Label[], seed: number): SeedEvaluation {
  const eligible = labels.filter(isEvaluationEligible);
  const assignment = assignFamilies(eligible.map(label => label.song_family), seed);
  const dev: Label[] = [];
  const test: Label[] = [];
  for (const label of eligible) {
    const split = assignment.get(label.song_family)!;
    (split === 'test' ? test : dev).push({ ...label, split });
  }
  const families = { dev: 0, test: 0 };
  for (const split of assignment.values()) families[split]++;
  const counts = countByClass(dev, test);
  return { seed, dev, test, families, counts, shortfalls: shortfallsOf(counts) };
}

export type SplitResult = SeedEvaluation & {
  first_seed: number;
  last_seed: number;
  /** Seeds tried before `seed` that missed a minimum. */
  rejected_seeds: number;
  /** IDs of labels left out because they are not evaluation-eligible. */
  excluded: string[];
  /** Annotators with labels in both splits. */
  annotator_overlap: { count: number; annotators: string[] };
};

export class SplitError extends Error {
  /** The seed whose split came closest to the minima. */
  readonly seed: number;
  readonly shortfalls: Shortfall[];
  constructor(message: string, seed: number, shortfalls: Shortfall[]) {
    super(message);
    this.name = 'SplitError';
    this.seed = seed;
    this.shortfalls = shortfalls;
  }
}

const describe = (shortfalls: readonly Shortfall[]) =>
  shortfalls.map(s => `${s.category} ${s.split} ${s.have} < ${s.need}`).join(', ');

/**
 * Tries seeds `first`, `first + 1`, … for SEED_ATTEMPTS seeds and returns the
 * split of the first seed that meets every C17 minimum. Throws a SplitError
 * with the class shortfalls of the closest seed when none does.
 */
export function splitLabels(labels: readonly Label[], { seed: first = FIRST_SEED } = {}): SplitResult {
  const last = first + SEED_ATTEMPTS - 1;
  const excluded = labels.filter(label => !isEvaluationEligible(label)).map(label => label.id);
  let closest: SeedEvaluation | null = null;
  const deficit = (e: SeedEvaluation) => e.shortfalls.reduce((sum, s) => sum + s.need - s.have, 0);
  for (let seed = first; seed <= last; seed++) {
    const evaluation = evaluateSeed(labels, seed);
    if (evaluation.shortfalls.length === 0) {
      const devAnnotators = new Set(evaluation.dev.map(label => label.annotator));
      const annotators = [...new Set(evaluation.test.map(label => label.annotator))]
        .filter(annotator => devAnnotators.has(annotator))
        .sort(byCodeUnit);
      return {
        ...evaluation,
        first_seed: first,
        last_seed: last,
        rejected_seeds: seed - first,
        excluded,
        annotator_overlap: { count: annotators.length, annotators },
      };
    }
    if (!closest || deficit(evaluation) < deficit(closest)) closest = evaluation;
  }
  throw new SplitError(
    `no seed from ${first} to ${last} meets the C17 split minima; the closest, seed ${closest!.seed}, ` +
      `falls short: ${describe(closest!.shortfalls)} (${excluded.length} ineligible labels not counted)`,
    closest!.seed,
    closest!.shortfalls,
  );
}

export type SplitSummary = Pick<SplitResult, 'seed' | 'first_seed' | 'last_seed' | 'rejected_seeds' | 'families' | 'counts' | 'excluded' | 'annotator_overlap'> & {
  labels: Record<Split, number>;
  test_sha256: string;
};

export type SplitFileOptions = { edition: string; seed?: number; outDir?: string };

/**
 * Splits a working label file and writes `dev.jsonl`, `test.jsonl`,
 * `test.sha256` (sha256sum format) and `split.json` (the chosen seed and the
 * summary) to `outDir`. Refuses to overwrite an existing split.
 */
export async function splitFile(input: string, { edition, seed = FIRST_SEED, outDir = DEFAULT_LABELS_DIR }: SplitFileOptions): Promise<SplitSummary> {
  // Q.4 fixes the search window at 42..141, so the frozen split is the first
  // qualifying seed from 42 and cannot be chosen by moving the start.
  if (seed !== FIRST_SEED) {
    throw new Error(`the split seed search always starts at ${FIRST_SEED}; got --seed ${seed}`);
  }
  const devPath = labelsPath('dev', outDir);
  const testPath = labelsPath('test', outDir);
  const shaPath = join(outDir, 'test.sha256');
  const recordPath = join(outDir, 'split.json');
  for (const path of [devPath, testPath, shaPath, recordPath]) {
    if (await lstat(path).then(() => true, () => false)) {
      throw new Error(`${path} already exists; a frozen split is never overwritten`);
    }
  }

  const manifest = await parseManifest(edition);
  const labels = await loadLabels(input, { requireEligible: false });
  validateLabels(labels, manifest);
  const result = splitLabels(labels, { seed });
  validateLabels([...result.dev, ...result.test], manifest);

  const devText = canonicalJsonl(result.dev);
  const testBytes = Buffer.from(canonicalJsonl(result.test), 'utf8');
  const digest = createHash('sha256').update(testBytes).digest('hex');
  const summary: SplitSummary = {
    seed: result.seed,
    first_seed: result.first_seed,
    last_seed: result.last_seed,
    rejected_seeds: result.rejected_seeds,
    labels: { dev: result.dev.length, test: result.test.length },
    families: result.families,
    counts: result.counts,
    excluded: result.excluded,
    annotator_overlap: result.annotator_overlap,
    test_sha256: digest,
  };
  await mkdir(outDir, { recursive: true });
  await writeFile(devPath, devText, { flag: 'wx' });
  await writeFile(testPath, testBytes, { flag: 'wx' });
  await writeFile(shaPath, `${digest}  test.jsonl\n`, { flag: 'wx' });
  await writeFile(recordPath, JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
  return summary;
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: { edition: { type: 'string' }, seed: { type: 'string' }, out: { type: 'string' } },
    });
    if (positionals.length !== 1 || !values.edition) {
      throw new Error('Usage: pnpm labels:split <working.jsonl> --edition <dir> [--seed 42] [--out <labels dir>]');
    }
    if (values.seed !== undefined && values.seed !== String(FIRST_SEED)) {
      throw new Error(`--seed must be ${FIRST_SEED}: the seed search always runs ${FIRST_SEED}..${FIRST_SEED + SEED_ATTEMPTS - 1}`);
    }
    const seed = FIRST_SEED;
    const summary = await splitFile(positionals[0]!, { edition: values.edition, seed, outDir: values.out });
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
