import type { AliasMatch, ByteSpan, Candidate, LineKeys, QueryPlanInput } from '@pg-tamil/wasm';
import { safeId, type Pool } from '../db/client.ts';
import { sql } from '../dist/candidates.ts';

type CandidateRow = Omit<Candidate, 'keys' | 'alias' | 'line_id' | 'song_id'> & LineKeys & {
  line_id: string;
  song_id: string;
  alias_id: string | null;
  alias_span_start_byte: number | null;
  alias_span_end_byte: number | null;
  alias_matched_by: AliasMatch | null;
};

function candidate(row: CandidateRow): Candidate<ByteSpan> {
  const { line_id, song_id, normalized, compact_ascii, roman_key, roman_skeleton,
    alias_id, alias_span_start_byte: start, alias_span_end_byte: end, alias_matched_by, ...line } = row;
  let alias: Candidate<ByteSpan>['alias'] = null;
  if (line.branch === 'e') {
    if (alias_id === null || start === null || end === null || alias_matched_by === null) {
      throw new Error('Incomplete alias candidate');
    }
    alias = { alias_id: safeId(alias_id), span: { start, end, unit: 'byte' }, matched_by: alias_matched_by };
  }
  return {
    ...line, line_id: safeId(line_id), song_id: safeId(song_id),
    keys: { normalized, compact_ascii, roman_key, roman_skeleton }, alias,
  };
}

function wrap(text: string): string {
  return '%' + text.replace(/[\\%_]/g, '\\$&') + '%';
}

/** C15. Each branch uses a single unnamed statement and can use a different
 * backend connection. Promise.all retains A–E order regardless of finish time. */
export async function fetchCandidates(
  pool: Pick<Pool, 'query'>, plan: QueryPlanInput, version: number, editionId: number,
): Promise<Candidate<ByteSpan>[]> {
  const branches: Promise<Candidate<ByteSpan>[]>[] = [];
  function run(statement: string, first: string | (string | null)[], fourth?: (string | null)[]) {
    const args: unknown[] = [first, version, safeId(editionId)];
    if (fourth) args.push(fourth);
    branches.push(pool.query<CandidateRow>(statement, args).then(({ rows }) => rows.map(candidate)));
  }

  const compact = plan.compact_patterns.map(p => p.text);
  const skeletons = plan.skeleton_variants.map(v => v.text);
  const long = (s: string) => s.length >= 3;
  if (plan.literal !== null) run(sql.a_literal, plan.literal);
  const patterns = compact.filter(long).map(wrap);
  if (patterns.length) run(sql.b_compact, patterns);
  if (plan.fuzzy_enabled && skeletons.length) run(sql.c_skeleton, skeletons);
  if (plan.fragments.length >= 2) {
    const cp = plan.fragments.map(f => f.compact === null ? null : wrap(f.compact));
    const sp = plan.fragments.map(f => plan.fuzzy_enabled && long(f.skeleton) ? wrap(f.skeleton) : null);
    if (cp.every((p, i) => p !== null || sp[i] !== null)) run(sql.d_song, cp, sp);
  }
  run(sql.e_alias, plan.tamil_only ? compact.map(wrap) : [], skeletons.filter(long).map(wrap));
  return (await Promise.all(branches)).flat();
}
