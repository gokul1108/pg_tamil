import { parseArgs } from 'node:util';
import { CATEGORIES, loadLabels, VERDICTS, type Category, type Label } from '@pg-tamil/harness/src/labels.ts';

// Cohen's κ for one category (phases.md Q.3, contracts.md C17, CR-10).
//
// κ uses the original paired verdicts in `review.votes` of every label in the
// category that has exactly two votes, whatever its `review.state`, because
// adjudication changes the state only. Labels with zero or one vote are
// excluded and reported. Each reviewer pair gets its own 2×2 table: rows are
// the verdicts of the pair's lower reviewer id (code-unit order), columns
// those of the higher id, and index 0 is `accept`, 1 is `reject`. The category
// κ is the κ of its only pair; with several pairs it is undefined and each
// pair's κ is reported (see README.md).

export type Verdict = (typeof VERDICTS)[number];
/** `table[row][column]`: row = lower reviewer id, column = higher reviewer id. */
export type Table = [[number, number], [number, number]];
export type KappaValue = { kappa: number | null; undefined_reason: string | null };
export type PairResult = { reviewers: [string, string]; labels: number; table: Table } & KappaValue;
export type KappaReport = {
  category: Category;
  verdicts: typeof VERDICTS;
  labels: number;
  excluded: { id: string; votes: number }[];
  reviewers: [string, string] | null;
  table: Table | null;
  pairs: PairResult[];
} & KappaValue;

/**
 * Cohen's κ = (pₒ − pₑ) / (1 − pₑ) of a 2×2 table, computed as
 * (n·agree − Σ rowᵢ·colᵢ) / (n² − Σ rowᵢ·colᵢ) so that only the final division
 * rounds. κ is undefined when the denominator is 0: an empty table, or every
 * verdict the same, which makes chance agreement 1.
 */
export function cohensKappa(table: Table): KappaValue {
  const [[aa, ar], [ra, rr]] = table;
  const n = aa + ar + ra + rr;
  if (n === 0) return { kappa: null, undefined_reason: 'no label in this category has two votes' };
  const chance = (aa + ar) * (aa + ra) + (ra + rr) * (ar + rr);
  const denominator = n * n - chance;
  if (denominator === 0) {
    const verdict = aa === n ? VERDICTS[0] : VERDICTS[1];
    return { kappa: null, undefined_reason: `every verdict is ${verdict}, so chance agreement is 1` };
  }
  return { kappa: (n * (aa + rr) - chance) / denominator, undefined_reason: null };
}

const index = (verdict: Verdict) => VERDICTS.indexOf(verdict);

/** Builds the κ report for `category` from already-loaded labels. */
export function kappaReport(labels: readonly Label[], category: Category): KappaReport {
  const excluded: KappaReport['excluded'] = [];
  const pairs = new Map<string, PairResult>();
  for (const label of labels) {
    if (label.category !== category) continue;
    const { votes } = label.review;
    if (votes.length !== 2) {
      excluded.push({ id: label.id, votes: votes.length });
      continue;
    }
    // The harness schema guarantees two distinct reviewers.
    const [low, high] = votes[0]!.reviewer < votes[1]!.reviewer ? [votes[0]!, votes[1]!] : [votes[1]!, votes[0]!];
    const key = JSON.stringify([low.reviewer, high.reviewer]);
    let pair = pairs.get(key);
    if (!pair) {
      pair = { reviewers: [low.reviewer, high.reviewer], labels: 0, table: [[0, 0], [0, 0]], kappa: null, undefined_reason: null };
      pairs.set(key, pair);
    }
    pair.labels++;
    pair.table[index(low.verdict)]![index(high.verdict)]!++;
  }

  const results = [...pairs.values()]
    .map(pair => ({ ...pair, ...cohensKappa(pair.table) }))
    .sort((a, b) => (a.reviewers[0] + '\u0000' + a.reviewers[1] < b.reviewers[0] + '\u0000' + b.reviewers[1] ? -1 : 1));
  const total = results.reduce((sum, pair) => sum + pair.labels, 0);
  const only = results.length === 1 ? results[0]! : null;
  let value: KappaValue;
  if (only) value = { kappa: only.kappa, undefined_reason: only.undefined_reason };
  else if (results.length === 0) value = cohensKappa([[0, 0], [0, 0]]);
  else value = { kappa: null, undefined_reason: `${results.length} reviewer pairs reviewed this category; see pairs for each pair's kappa` };

  return {
    category,
    verdicts: VERDICTS,
    labels: total,
    excluded,
    reviewers: only?.reviewers ?? null,
    table: only?.table ?? null,
    ...value,
    pairs: results,
  };
}

function parseCategory(name: string): Category {
  if (!(CATEGORIES as readonly string[]).includes(name)) {
    throw new Error(`unknown category ${name}; expected one of ${CATEGORIES.join(', ')}`);
  }
  return name as Category;
}

/** Loads a working label file through the guarded harness loader and reports κ. */
export async function kappaFile(path: string, category: string): Promise<KappaReport> {
  const checked = parseCategory(category);
  return kappaReport(await loadLabels(path, { requireEligible: false }), checked);
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { category: { type: 'string' } } });
    if (positionals.length !== 1 || !values.category) {
      throw new Error('Usage: pnpm labels:kappa <jsonl> --category <name>');
    }
    console.log(JSON.stringify(await kappaFile(positionals[0]!, values.category), null, 2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
