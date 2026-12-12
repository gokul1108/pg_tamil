import { describe, expect, test } from 'vitest';
import { clusteredBootstrap, mcnemarExact, mulberry32, pairedBootstrapDiff, wilson } from '../src/stats.ts';

describe('wilson', () => {
  test('wilson 85/100', () => {
    const [lo, hi] = wilson(85, 100);
    expect(lo).toBeCloseTo(0.767, 3);
    expect(hi).toBeCloseTo(0.907, 3);
  });

  test('stays inside [0, 1] at the extremes', () => {
    const [lo0, hi0] = wilson(0, 20);
    expect(lo0).toBe(0);
    expect(hi0).toBeGreaterThan(0);
    const [lo1, hi1] = wilson(20, 20);
    expect(hi1).toBe(1);
    expect(lo1).toBeLessThan(1);
  });

  test('n = 0 gives the uninformative interval', () => {
    expect(wilson(0, 0)).toEqual([0, 1]);
  });

  test('rejects impossible counts', () => {
    expect(() => wilson(5, 4)).toThrow(RangeError);
    expect(() => wilson(-1, 4)).toThrow(RangeError);
    expect(() => wilson(1.5, 4)).toThrow(RangeError);
  });
});

describe('mcnemarExact', () => {
  test('mcnemar exact b=10 c=2', () => expect(mcnemarExact(10, 2)).toBeCloseTo(0.0386, 4));

  test('is symmetric in b and c', () => expect(mcnemarExact(2, 10)).toBe(mcnemarExact(10, 2)));

  test('no discordant pairs gives p = 1', () => expect(mcnemarExact(0, 0)).toBe(1));

  test('equal counts are capped at 1', () => expect(mcnemarExact(5, 5)).toBe(1));

  test('large counts stay finite', () => {
    const p = mcnemarExact(3000, 2000);
    expect(Number.isFinite(p)).toBe(true);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1e-10);
    expect(mcnemarExact(1500, 1500)).toBe(1);
  });
});

describe('mulberry32', () => {
  test('is deterministic for a seed and yields [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(xs[0]);
  });
});

describe('clusteredBootstrap', () => {
  const v = [1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0];
  const cl = ['a', 'a', 'b', 'b', 'c', 'c', 'd', 'd', 'e', 'e', 'f', 'f'];
  const o = { iters: 10000, seed: 42 };

  test('bootstrap is deterministic for a seed', () => expect(clusteredBootstrap(v, cl, o)).toEqual(clusteredBootstrap(v, cl, o)));

  test('a different seed gives a different interval', () => {
    // Continuous values, one per family, so percentiles are not tied across seeds.
    const xs = [0.13, 0.71, 0.29, 0.97, 0.05, 0.58, 0.44, 0.83, 0.36, 0.62, 0.21, 0.9];
    const fam = xs.map((_, i) => `f${i}`);
    expect(clusteredBootstrap(xs, fam, { iters: 200, seed: 1 })).not.toEqual(clusteredBootstrap(xs, fam, { iters: 200, seed: 2 }));
  });

  test('estimate is the plain mean and lies inside the interval', () => {
    const r = clusteredBootstrap(v, cl, o);
    expect(r.estimate).toBeCloseTo(8 / 12, 10);
    expect(r.lo).toBeLessThanOrEqual(r.estimate);
    expect(r.hi).toBeGreaterThanOrEqual(r.estimate);
    expect(r.lo).toBeGreaterThanOrEqual(0);
    expect(r.hi).toBeLessThanOrEqual(1);
  });

  test('constant values give a zero-width interval', () => {
    expect(clusteredBootstrap([1, 1, 1], ['a', 'b', 'c'], o)).toEqual({ estimate: 1, lo: 1, hi: 1 });
  });

  test('a single cluster gives a zero-width interval', () => {
    const r = clusteredBootstrap([1, 0, 1, 0], ['a', 'a', 'a', 'a'], o);
    expect(r).toEqual({ estimate: 0.5, lo: 0.5, hi: 0.5 });
  });

  test('empty input gives NaN', () => {
    const r = clusteredBootstrap([], [], o);
    expect(r.estimate).toBeNaN();
    expect(r.lo).toBeNaN();
    expect(r.hi).toBeNaN();
  });

  test('rejects mismatched lengths', () => {
    expect(() => clusteredBootstrap([1, 0], ['a'], o)).toThrow(RangeError);
  });
});

describe('pairedBootstrapDiff', () => {
  const o = { iters: 5000, seed: 42 };

  test('a dominating system has a positive difference', () => {
    const r = pairedBootstrapDiff([1, 1, 1, 1], [0, 0, 0, 0], ['a', 'b', 'c', 'd'], o);
    expect(r).toEqual({ estimate: 1, lo: 1, hi: 1 });
  });

  test('identical systems differ by exactly zero', () => {
    const a = [1, 0, 1, 0, 1];
    expect(pairedBootstrapDiff(a, a, ['a', 'b', 'c', 'd', 'e'], o)).toEqual({ estimate: 0, lo: 0, hi: 0 });
  });

  test('is deterministic and resamples families, not queries', () => {
    const a = [1, 1, 0, 1, 1, 0];
    const b = [0, 1, 0, 0, 1, 0];
    const cl = ['x', 'x', 'y', 'y', 'z', 'z'];
    const r = pairedBootstrapDiff(a, b, cl, o);
    expect(r).toEqual(pairedBootstrapDiff(a, b, cl, o));
    expect(r.estimate).toBeCloseTo(2 / 6, 10);
    // Only three families: every resample's diff is a mean over whole pairs of rows.
    expect(r.lo).toBeGreaterThanOrEqual(0);
    expect(r.hi).toBeLessThanOrEqual(0.5);
  });

  test('rejects mismatched lengths', () => {
    expect(() => pairedBootstrapDiff([1], [1, 0], ['a', 'b'], o)).toThrow(RangeError);
  });
});
