import {
  BUNDLE_SHA256, RULES_VERSION, planQuery, rank,
  type ByteSpan, type Candidate, type QueryPlanInput, type RankedLine, type RankedSong, type Ranking,
  type RankStatus, type TermStats,
} from '../core.ts';
import { getPool, type Pool } from '../db/client.ts';
import { loadQueryStats } from '../db/stats.ts';
import { analysisValue } from '../db/write.ts';
import { fetchCandidates } from './candidates.ts';
import { resolveEdition } from './editions.ts';

interface SearchOptions { edition: string; signal?: AbortSignal }
export type SearchLine = Omit<RankedLine, 'song_id' | 'tier'> & {
  edition_code: string;
  original_line: string;
  matched_text: string;
  rank_tier: RankedLine['tier'];
};
export interface SearchResponse {
  status: RankStatus;
  rules_version: number;
  bundle_sha256: string;
  query: string;
  results: SearchLine[];
  songs: Omit<RankedSong, 'song_id'>[];
  suggestions: SearchLine[];
}

/** Planning and ranking. Production always uses the WASM core; Run E calls the SQL functions (T6.3). */
export interface SearchEngine {
  /** The plan without term statistics. Candidate retrieval does not depend on them. */
  draft(query: string): Promise<QueryPlanInput>;
  /** Plans again with the statistics and ranks. Spans are UTF-16 into each line's original text. */
  rank(query: string, stats: TermStats, candidates: Candidate<ByteSpan>[]): Promise<Ranking>;
}

const wasm: SearchEngine = {
  draft: async query => analysisValue(planQuery(query, RULES_VERSION, { song_count: 0, terms: [] })),
  rank: async (query, stats, candidates) =>
    analysisValue(rank(analysisValue(planQuery(query, RULES_VERSION, stats)), candidates)),
};

/** The pre-ranking natural keys are for Run D's recall calculation only. */
export async function searchDetailed(query: string, { edition, signal }: SearchOptions) {
  signal?.throwIfAborted();
  const id = await resolveEdition(edition);
  return searchEdition(query, { pool: getPool('reader'), id, edition, signal });
}

/** The same search on an explicit pool and edition ID. Run D uses it on a disposable database. */
export async function searchEdition(
  query: string, { pool, id, edition, signal, engine = wasm }: SearchOptions & { pool: Pool; id: number; engine?: SearchEngine },
) {
  signal?.throwIfAborted();
  // Candidate keys are independent of IDF. Fetch both inputs concurrently.
  const draft = await engine.draft(query);
  const [stats, candidates] = await Promise.all([
    loadQueryStats(pool, RULES_VERSION, id, draft.fragments.map(f => f.skeleton)),
    fetchCandidates(pool, draft, RULES_VERSION, id),
  ]);
  signal?.throwIfAborted();
  const ranking = await engine.rank(query, stats, candidates);

  // Match the winning revision if different branches observed a concurrent edit.
  const originals = new Map(candidates.map(c => [`${c.line_id}/${c.source_revision}`, c.original_text]));
  function display({ song_id: _id, tier, ...line }: RankedLine): SearchLine {
    const original = originals.get(`${line.line_id}/${line.source_revision}`);
    if (original === undefined) throw new Error('Missing ranked source');
    return {
      ...line, edition_code: edition, original_line: original, rank_tier: tier,
      matched_text: line.spans.map(s => original.slice(s.start, s.end)).join(' … '),
    };
  }
  const response: SearchResponse = {
    status: ranking.status, rules_version: RULES_VERSION, bundle_sha256: BUNDLE_SHA256, query,
    results: ranking.results.map(display),
    songs: ranking.songs.map(({ song_id: _id, ...song }) => song),
    suggestions: ranking.suggestions.map(display),
  };
  return { response, candidates: candidates.map(({ song_number, line_no }) => ({ song_number, line_no })) };
}

export async function search(q: string, opts: SearchOptions): Promise<SearchResponse> {
  return (await searchDetailed(q, opts)).response;
}
