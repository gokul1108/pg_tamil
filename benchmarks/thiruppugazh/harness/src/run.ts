/** Running a search system over a label set (phases.md T0.4). */
import type { Label } from './labels.ts';

export type LineRef = { song_number: string; line_no: number };

export type SystemResult = {
  status: 'ok' | 'no_confident_match';
  /** Lines that reached ranking, before ranking. Used for candidate recall. */
  candidates: LineRef[];
  /** Confident line results, best first. */
  lines: (LineRef & { score: number })[];
  /** Confident song results, best first. */
  songs: { song_number: string; supporting_lines: number[]; score: number }[];
};

export interface SearchSystem {
  name: string;
  search(query: string): Promise<SystemResult>;
}

export type QueryOutcome = {
  label: Label;
  result: SystemResult;
  /** Wall-clock time of `search`, in milliseconds. */
  ms: number;
};

export type RunResult = {
  system: string;
  outcomes: QueryOutcome[];
};

/**
 * Runs every label's query through `sys`, one at a time and in label order,
 * so that per-query latency is not distorted by concurrency.
 */
export async function runSystem(sys: SearchSystem, labels: readonly Label[]): Promise<RunResult> {
  const outcomes: QueryOutcome[] = [];
  for (const label of labels) {
    const t0 = performance.now();
    let result: SystemResult;
    try {
      result = await sys.search(label.query);
    } catch (e) {
      throw new Error(`${sys.name}: search failed for label ${label.id}: ${(e as Error).message}`, { cause: e });
    }
    outcomes.push({ label, result, ms: performance.now() - t0 });
  }
  return { system: sys.name, outcomes };
}

/** The same run restricted to the outcomes that satisfy `keep`. */
export function filterRun(run: RunResult, keep: (o: QueryOutcome) => boolean): RunResult {
  return { system: run.system, outcomes: run.outcomes.filter(keep) };
}
