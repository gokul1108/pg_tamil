/**
 * Evaluation statistics. These may use floats (contracts.md, General
 * conventions); nothing here feeds keys, scores or spans.
 */

/** The two-sided 95% normal quantile. */
export const Z95 = 1.959963984540054;

/** Wilson score interval for a binomial proportion. `n = 0` gives `[0, 1]`. */
export function wilson(successes: number, n: number, z: number = Z95): [number, number] {
  if (!Number.isInteger(successes) || !Number.isInteger(n) || n < 0 || successes < 0 || successes > n) {
    throw new RangeError(`wilson: need integers 0 <= successes <= n, got ${successes}/${n}`);
  }
  if (n === 0) return [0, 1];
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

/**
 * Exact two-sided McNemar test: a binomial test of `b` against `b + c`
 * discordant pairs with p = 1/2. Computed in log space so large counts do not
 * underflow.
 */
export function mcnemarExact(b: number, c: number): number {
  if (!Number.isInteger(b) || !Number.isInteger(c) || b < 0 || c < 0) {
    throw new RangeError(`mcnemarExact: need non-negative integers, got ${b}, ${c}`);
  }
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  // log P(X = i) for X ~ Binomial(n, 1/2), for i = 0..k.
  const logs: number[] = [];
  let logP = n * Math.log(0.5);
  for (let i = 0; i <= k; i++) {
    logs.push(logP);
    logP += Math.log((n - i) / (i + 1));
  }
  // The terms grow monotonically for k <= n/2, so the last one is the largest;
  // avoids spreading a large array into Math.max.
  const max = logs[logs.length - 1]!;
  const tail = Math.exp(max) * logs.reduce((s, l) => s + Math.exp(l - max), 0);
  return Math.min(1, 2 * tail);
}

/** Discordant-pair counts for paired binary outcomes: b = a only, c = b only. */
export function discordantPairs(a: readonly boolean[], b: readonly boolean[]): { b: number; c: number } {
  if (a.length !== b.length) throw new RangeError('discordantPairs: inputs differ in length');
  let onlyA = 0;
  let onlyB = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && !b[i]) onlyA++;
    else if (!a[i] && b[i]) onlyB++;
  }
  return { b: onlyA, c: onlyB };
}

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type BootstrapOptions = {
  /** Number of resamples. Default 10000. */
  iters?: number;
  /** mulberry32 seed. Default 42. */
  seed?: number;
  /** Two-sided level; the interval is the [alpha/2, 1 - alpha/2] percentile range. Default 0.05. */
  alpha?: number;
};

export type Interval = { estimate: number; lo: number; hi: number };

/**
 * Percentile bootstrap of the mean of `values`, resampling whole clusters
 * (song families) with replacement. `estimate` is the plain mean.
 */
export function clusteredBootstrap(
  values: readonly number[],
  clusters: readonly string[],
  opts: BootstrapOptions = {},
): Interval {
  if (values.length !== clusters.length) throw new RangeError('clusteredBootstrap: values and clusters differ in length');
  return bootstrapMeanDiff(values, null, clusters, opts);
}

/**
 * Paired percentile bootstrap of mean(a) − mean(b) over the same queries,
 * resampling whole clusters with replacement.
 */
export function pairedBootstrapDiff(
  a: readonly number[],
  b: readonly number[],
  clusters: readonly string[],
  opts: BootstrapOptions = {},
): Interval {
  if (a.length !== b.length || a.length !== clusters.length) {
    throw new RangeError('pairedBootstrapDiff: a, b and clusters differ in length');
  }
  return bootstrapMeanDiff(a, b, clusters, opts);
}

function bootstrapMeanDiff(
  a: readonly number[],
  b: readonly number[] | null,
  clusters: readonly string[],
  opts: BootstrapOptions,
): Interval {
  const { iters = 10000, seed = 42, alpha = 0.05 } = opts;
  if (!Number.isInteger(iters) || iters < 1) throw new RangeError('bootstrap: iters must be a positive integer');
  if (!(alpha > 0 && alpha < 1)) throw new RangeError('bootstrap: alpha must be in (0, 1)');
  if (a.length === 0) return { estimate: NaN, lo: NaN, hi: NaN };

  // Per-cluster sums and sizes, clusters in first-appearance order so the
  // result depends only on the input order and the seed.
  const index = new Map<string, number>();
  const sums: number[] = [];
  const sizes: number[] = [];
  for (let i = 0; i < a.length; i++) {
    const key = clusters[i]!;
    let k = index.get(key);
    if (k === undefined) {
      k = sums.length;
      index.set(key, k);
      sums.push(0);
      sizes.push(0);
    }
    sums[k]! += a[i]! - (b ? b[i]! : 0);
    sizes[k]! += 1;
  }

  const estimate = sums.reduce((s, x) => s + x, 0) / a.length;
  const m = sums.length;
  const rand = mulberry32(seed);
  const stats = new Float64Array(iters);
  for (let it = 0; it < iters; it++) {
    let s = 0;
    let n = 0;
    for (let j = 0; j < m; j++) {
      const k = Math.floor(rand() * m);
      s += sums[k]!;
      n += sizes[k]!;
    }
    stats[it] = s / n;
  }
  stats.sort();
  return { estimate, lo: quantile(stats, alpha / 2), hi: quantile(stats, 1 - alpha / 2) };
}

/** Linear-interpolation quantile (Hyndman–Fan type 7) of sorted data. */
function quantile(sorted: Float64Array, q: number): number {
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}
