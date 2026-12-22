import { renderComparison, strongestBaseline } from '@pg-tamil/harness/src/compare.ts';
import { firstAcceptedRank, hitAt, negativeFalseConfidentRate, songHitAt } from '@pg-tamil/harness/src/metrics.ts';
import { categorySection, pct, table } from '@pg-tamil/harness/src/report.ts';
import { filterRun, type QueryOutcome, type RunResult } from '@pg-tamil/harness/src/run.ts';
import type { QuerySet } from './queries.ts';

/** Position of the right line, or of the right kural when the query is a whole kural. */
export function rankOf(o: QueryOutcome): number | null {
  const song = o.label.accept_song?.song_number;
  if (song === undefined) return firstAcceptedRank(o);
  const i = o.result.status === 'ok' ? o.result.songs.findIndex(s => s.song_number === song) : -1;
  return i < 0 ? null : i + 1;
}

const share = (x: number, system: string) => system === 'D' ? `**${pct(x)}%**` : `${pct(x)}%`;
const ordinal = (n: number) => n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;

function percentile(sorted: readonly number[], p: number): string {
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!.toFixed(1);
}

/** Output depends only on the arguments. Run D is pg_tamil; the others are baselines. */
export function renderKural(sets: readonly QuerySet[], runs: readonly RunResult[], environment: unknown): string {
  const part = (run: RunResult, set: QuerySet) => {
    const ids = new Set(set.labels.map(l => l.id));
    return filterRun(run, o => ids.has(o.label.id));
  };
  const isAbsent = (set: QuerySet) => set.category === 'negative';
  const positive = sets.filter(s => !isAbsent(s));
  const summary = (rows: readonly QuerySet[], measure: (run: RunResult, set: QuerySet) => number) => table(
    ['Query', 'n', ...runs.map(r => r.system)],
    rows.map(set => [set.title, String(set.labels.length), ...runs.map(r => share(measure(part(r, set), set), r.system))]));
  const right = (k: number) => summary(positive, (run, set) => set.category === 'cross_line' ? songHitAt(run, k) : hitAt(run, k));
  const d = runs.find(r => r.system === 'D');
  const misses = (d?.outcomes ?? []).filter(o => o.label.category !== 'negative' && rankOf(o) !== 1).map(o => {
    const rank = rankOf(o);
    const wanted = o.label.accept_song?.song_number ?? o.label.accept.map(a => a.song_number).join(', ');
    return [o.label.id, o.label.query, wanted, rank !== null ? ordinal(rank) : o.result.status === 'ok' ? 'other kurals only' : 'no answer'];
  });
  const baselines = runs.filter(r => r.system !== 'D');
  return [
    '## Right answer first', right(1),
    '## Right answer in the top five', right(5),
    '## Wrong answer to a line that is not there', 'Lower is better.', summary(sets.filter(isAbsent), negativeFalseConfidentRate),
    '## Time per search', table(['Run', 'p50 ms', 'p95 ms'], runs.map(r => {
      const ms = r.outcomes.map(o => o.ms).sort((a, b) => a - b);
      return [r.system, percentile(ms, 0.5), percentile(ms, 0.95)];
    })),
    '## Every miss of pg_tamil',
    misses.length ? table(['Id', 'Query', 'Right kural', 'Found'], misses) : 'None.',
    '## Details',
    'Intervals are 95%. "Song" means a whole kural here. Hit rates use Wilson intervals. MRR, recall and differences resample kurals.',
    ...sets.flatMap(set => {
      const parts = runs.map(r => part(r, set));
      const own = parts.find(r => r.system === 'D');
      const best = strongestBaseline(parts.filter(r => baselines.some(b => b.system === r.system)), set.category);
      return [`### ${set.title}`, categorySection(set.category, parts),
        ...(own && best ? [`Against the strongest baseline:`, renderComparison([[own, best, set.category]])] : [])];
    }),
    '## Environment', JSON.stringify(environment, null, 2).split('\n').map(line => '    ' + line).join('\n'),
  ].join('\n\n') + '\n';
}
