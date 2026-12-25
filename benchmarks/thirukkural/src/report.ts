import { renderComparison, strongestBaseline } from '@pg-tamil/harness/src/compare.ts';
import { firstAcceptedRank, hitAt, negativeFalseConfidentRate, songHitAt } from '@pg-tamil/harness/src/metrics.ts';
import { categorySection, pct, table } from '@pg-tamil/harness/src/report.ts';
import { filterRun, type QueryOutcome, type RunResult } from '@pg-tamil/harness/src/run.ts';
import type { Diagnosis } from './diagnose.ts';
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

/** What pg_tamil gave instead of the right answer in first place. */
function found(o: QueryOutcome): string {
  const rank = rankOf(o);
  if (rank !== null) return ordinal(rank);
  if (o.result.status !== 'ok') return 'no answer';
  const right = new Set(o.label.accept.map(a => a.song_number));
  return o.result.songs.some(s => right.has(s.song_number)) ? 'right kural, other line' : 'other kurals only';
}

function followUp({ missed, fetched, bothLines, respelled }: Diagnosis): string {
  return table(['Whole kurals in Tanglish that pg_tamil did not put first', String(missed)], [
    ['The right kural was among the lines it fetched', String(fetched)],
    ['Each of the two lines finds the kural when searched alone', String(bothLines)],
    ['Found after writing `i` as `y` where it stands for ய்', String(respelled)],
  ]);
}

/** Text that someone typed, so that it cannot act as Markdown or HTML. */
export const literal = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, '\\$&');

const answer = ({ status, lines, songs }: QueryOutcome['result']) => JSON.stringify([status, lines, songs]);

/** The first queries of a run pay for connections and caches, so these run once untimed. */
export const warmUp = <T>(labels: readonly T[]): T[] => labels.filter((_, i) => i % 20 === 0);

/** Output depends only on the arguments. Run D is pg_tamil and S its SQL example. The others are baselines. */
export function renderKural(sets: readonly QuerySet[], runs: readonly RunResult[], environment: unknown, diagnosis?: Diagnosis): string {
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
    const wanted = o.label.accept_song?.song_number ?? [...new Set(o.label.accept.map(a => a.song_number))].join(', ');
    return [o.label.id, literal(o.label.query), wanted, found(o)];
  });
  const wrong = (d?.outcomes ?? []).filter(o => o.label.category === 'negative' && o.result.status === 'ok')
    .map(o => [o.label.id, literal(o.label.query), o.result.lines[0] ? `${o.result.lines[0].song_number}, line ${o.result.lines[0].line_no}` : `${o.result.songs[0]!.song_number}`]);
  const s = runs.find(r => r.system === 'S');
  const same = s?.outcomes.filter((o, i) => d && answer(o.result) === answer(d.outcomes[i]!.result)).length;
  // The SQL example does not say which lines it fetched, so the detailed tables leave it out.
  const detailed = runs.filter(r => r !== s);
  const baselines = detailed.filter(r => r !== d);
  return [
    '## Right answer first',
    positive.every(set => set.category === 'cross_line')
      ? 'The right answer is the number of the kural, whichever part of it the query has.'
      : 'For a whole kural, the right answer is its number. For every other query it is the line itself.', right(1),
    '## Right answer in the top five', right(5),
    '## Wrong answer to a text that is not there', 'Lower is better.', summary(sets.filter(isAbsent), negativeFalseConfidentRate),
    '## Time per search',
    `One search at a time, all sets together, after ${warmUp(sets.flatMap(s => s.labels)).length} untimed warm-up queries spread over the sets. The runs follow each other, so small differences mean little.`, table(['Run', 'p50 ms', 'p95 ms'], runs.map(r => {
      const ms = r.outcomes.map(o => o.ms).sort((a, b) => a - b);
      return [r.system, percentile(ms, 0.5), percentile(ms, 0.95)];
    })),
    '## Every miss of pg_tamil',
    misses.length ? table(['Id', 'Query', 'Right kural', 'Found'], misses) : 'None.',
    ...(wrong.length ? ['## Every wrong answer of pg_tamil to an absent text', table(['Id', 'Query', 'Kural given'], wrong)] : []),
    ...(s && d ? ['## The SQL example', `It gave the same lines, kurals and scores as pg_tamil in the application for ${same} of ${s.outcomes.length} queries.`] : []),
    ...(diagnosis ? ['## Follow-up', followUp(diagnosis)] : []),
    '## Details',
    'Intervals are 95%. "Song" means a whole kural here. Hit rates use Wilson intervals. MRR, recall and differences resample kurals. "Cross-line Hit@5" also needs both lines of the kural listed as support. The strongest baseline is the best of A to C on the first metric shown, picked after the run.',
    ...sets.flatMap(set => {
      const parts = detailed.map(r => part(r, set));
      const own = parts.find(r => r.system === 'D');
      const best = strongestBaseline(parts.filter(r => baselines.some(b => b.system === r.system)), set.category);
      return [`### ${set.title}`, categorySection(set.category, parts),
        ...(own && best ? [`Against the strongest baseline:`, renderComparison([[own, best, set.category]])] : [])];
    }),
    '## Environment', JSON.stringify(environment, null, 2).split('\n').map(line => '    ' + line).join('\n'),
  ].join('\n\n') + '\n';
}
