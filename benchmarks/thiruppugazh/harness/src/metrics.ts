/**
 * Retrieval metrics over a run (phases.md T0.4, plan §6 "Measures").
 *
 * Each metric has a `*Samples` form: one value per unit of measurement,
 * tagged with the label's song family so the statistics in `stats.ts` can
 * resample by family. The metric itself is the mean of its samples, and is
 * NaN when the run has no unit the metric applies to.
 *
 * Conventions:
 * - Line metrics (Hit@k, MRR) apply to labels with a non-empty `accept`
 *   (never `negative`). A label's rank is the 1-based position of the first
 *   accepted line in `lines`.
 * - A `no_confident_match` answer has no ranked lines or songs (C11), so it
 *   is a miss for every positive label, whatever the system put in `lines`.
 * - A negative label is false-confident when `status === 'ok'`, whether the
 *   confident answer is a line, a song, or both.
 */
import type { Category, Label } from './labels.ts';
import type { QueryOutcome, RunResult, SystemResult } from './run.ts';

export type Sample = { id: string; cluster: string; value: number };

const key = (song_number: string, line_no: number) => `${song_number}\u0000${line_no}`;

function rankedLines(result: SystemResult): SystemResult['lines'] {
  return result.status === 'ok' ? result.lines : [];
}

function rankedSongs(result: SystemResult): SystemResult['songs'] {
  return result.status === 'ok' ? result.songs : [];
}

const isLinePositive = (l: Label) => l.category !== 'negative' && l.accept.length > 0;

/** 1-based rank of the best accepted line, or null if none was returned. */
export function firstAcceptedRank(o: QueryOutcome): number | null {
  const accepted = new Set(o.label.accept.map((a) => key(a.song_number, a.line_no)));
  const i = rankedLines(o.result).findIndex((l) => accepted.has(key(l.song_number, l.line_no)));
  return i < 0 ? null : i + 1;
}

const mean = (samples: readonly Sample[]) =>
  samples.length === 0 ? NaN : samples.reduce((s, x) => s + x.value, 0) / samples.length;

const sample = (o: QueryOutcome, value: number): Sample => ({ id: o.label.id, cluster: o.label.song_family, value });

export function hitAtSamples(run: RunResult, k: number): Sample[] {
  return run.outcomes.filter((o) => isLinePositive(o.label)).map((o) => {
    const r = firstAcceptedRank(o);
    return sample(o, r !== null && r <= k ? 1 : 0);
  });
}

/** Line Hit@k: the share of positive labels with an accepted line in the first k. */
export function hitAt(run: RunResult, k: number): number {
  return mean(hitAtSamples(run, k));
}

export function mrrSamples(run: RunResult): Sample[] {
  return run.outcomes.filter((o) => isLinePositive(o.label)).map((o) => {
    const r = firstAcceptedRank(o);
    return sample(o, r === null ? 0 : 1 / r);
  });
}

/** Mean reciprocal rank of the best accepted line (0 when absent). */
export function mrr(run: RunResult): number {
  return mean(mrrSamples(run));
}

/** Target songs: `accept_song` plus the songs of accepted lines. */
function targetSongs(l: Label): Set<string> {
  const songs = new Set(l.accept.map((a) => a.song_number));
  if (l.accept_song) songs.add(l.accept_song.song_number);
  return songs;
}

export function songHitAtSamples(run: RunResult, k: number): Sample[] {
  return run.outcomes
    .filter((o) => o.label.category !== 'negative' && targetSongs(o.label).size > 0)
    .map((o) => {
      const targets = targetSongs(o.label);
      const hit = rankedSongs(o.result).slice(0, k).some((s) => targets.has(s.song_number));
      return sample(o, hit ? 1 : 0);
    });
}

/** Song Hit@k: the share of labels with a target song among the first k songs. */
export function songHitAt(run: RunResult, k: number): number {
  return mean(songHitAtSamples(run, k));
}

/**
 * One sample per `cross_line` label: 1 if a song among the first k is the
 * expected one and its supporting lines include every expected line.
 */
export function crossLineHitAtSamples(run: RunResult, k: number): Sample[] {
  return run.outcomes.flatMap((o) => {
    const expected = o.label.accept_song;
    if (o.label.category !== 'cross_line' || !expected) return [];
    const hit = rankedSongs(o.result).slice(0, k).some((s) => s.song_number === expected.song_number
      && expected.supporting_lines.every((line) => s.supporting_lines.includes(line)));
    return [sample(o, hit ? 1 : 0)];
  });
}

/** One sample per accepted line: 1 if it is among the pre-ranking candidates. */
export function candidateRecallSamples(run: RunResult): Sample[] {
  const out: Sample[] = [];
  for (const o of run.outcomes) {
    if (!isLinePositive(o.label)) continue;
    const candidates = new Set(o.result.candidates.map((c) => key(c.song_number, c.line_no)));
    for (const a of o.label.accept) out.push(sample(o, candidates.has(key(a.song_number, a.line_no)) ? 1 : 0));
  }
  return out;
}

/** The share of accepted lines that survive into the candidate set before ranking. */
export function candidateRecall(run: RunResult): number {
  return mean(candidateRecallSamples(run));
}

export function negativeFalseConfidentSamples(run: RunResult): Sample[] {
  return run.outcomes
    .filter((o) => o.label.category === 'negative')
    .map((o) => sample(o, o.result.status === 'ok' ? 1 : 0));
}

/** The share of negative labels that received a confident answer. */
export function negativeFalseConfidentRate(run: RunResult): number {
  return mean(negativeFalseConfidentSamples(run));
}

export function ambiguousRecallAt5Samples(run: RunResult): Sample[] {
  return run.outcomes
    .filter((o) => o.label.category === 'ambiguous' && o.label.accept.length > 0)
    .map((o) => {
      const top = new Set(rankedLines(o.result).slice(0, 5).map((l) => key(l.song_number, l.line_no)));
      const accepted = new Set(o.label.accept.map((a) => key(a.song_number, a.line_no)));
      let found = 0;
      for (const a of accepted) if (top.has(a)) found++;
      return sample(o, found / accepted.size);
    });
}

/**
 * Ambiguous recall@5: per `ambiguous` label, the fraction of its accepted
 * lines found in the first five lines, averaged over labels.
 */
export function ambiguousRecallAt5(run: RunResult): number {
  return mean(ambiguousRecallAt5Samples(run));
}

export type CategoryMetrics = {
  /** Labels in the category. */
  n: number;
  hit1: number;
  hit5: number;
  mrr: number;
  songHit5: number;
  candidateRecall: number;
  falseConfidentRate: number;
  ambiguousRecall5: number;
};

export function metricsOf(run: RunResult): CategoryMetrics {
  return {
    n: run.outcomes.length,
    hit1: hitAt(run, 1),
    hit5: hitAt(run, 5),
    mrr: mrr(run),
    songHit5: songHitAt(run, 5),
    candidateRecall: candidateRecall(run),
    falseConfidentRate: negativeFalseConfidentRate(run),
    ambiguousRecall5: ambiguousRecallAt5(run),
  };
}

/** The run split by label category, in first-appearance order. */
export function splitByCategory(run: RunResult): Map<Category, RunResult> {
  const out = new Map<Category, RunResult>();
  for (const o of run.outcomes) {
    let sub = out.get(o.label.category);
    if (!sub) out.set(o.label.category, (sub = { system: run.system, outcomes: [] }));
    sub.outcomes.push(o);
  }
  return out;
}

/** Every metric, computed separately for each category present in the run. */
export function byCategory(run: RunResult): Partial<Record<Category, CategoryMetrics>> {
  const out: Partial<Record<Category, CategoryMetrics>> = {};
  for (const [cat, sub] of splitByCategory(run)) out[cat] = metricsOf(sub);
  return out;
}
