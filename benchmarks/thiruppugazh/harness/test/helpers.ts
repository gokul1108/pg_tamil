import type { Label } from '../src/labels.ts';
import type { QueryOutcome, RunResult, SystemResult } from '../src/run.ts';

type LineKey = { song_number: string; line_no: number };

/** A valid C17 label with overridable fields. */
export function mkLabel(over: Partial<Label> & Pick<Label, 'id'>): Label {
  const category = over.category ?? 'tanglish';
  return {
    query: `query ${over.id}`,
    category,
    split: 'dev',
    song_family: category === 'negative' ? `neg-${over.id}` : '1',
    edition_code: 'pilot-edition',
    edition_revision: '2026-12-01',
    accept: [],
    accept_song: null,
    confusable: [],
    annotator: 'r03',
    review: { state: 'approved', votes: [] },
    alias_served: false,
    ...over,
  };
}

export function acceptOf(song_number: string, line_no: number): Label['accept'][number] {
  return { song_number, line_no, spans: [{ start: 0, end: 4, unit: 'utf16' }] };
}

/** An `ok` result whose ranked lines are exactly `lines`, in order. */
export function okLines(lines: LineKey[], candidates: LineKey[] = lines): SystemResult {
  return {
    status: 'ok',
    candidates,
    lines: lines.map((l, i) => ({ ...l, score: 1000 - i })),
    songs: [],
  };
}

export function abstain(candidates: LineKey[] = []): SystemResult {
  return { status: 'no_confident_match', candidates, lines: [], songs: [] };
}

export function mkRun(outcomes: Array<[Label, SystemResult]>, system = 'test'): RunResult {
  return {
    system,
    outcomes: outcomes.map(([label, result]): QueryOutcome => ({ label, result, ms: 0 })),
  };
}

/** `n` distinct distractor lines that no label accepts. */
export function distractors(n: number): LineKey[] {
  return Array.from({ length: n }, (_, i) => ({ song_number: 'X', line_no: i + 1 }));
}
