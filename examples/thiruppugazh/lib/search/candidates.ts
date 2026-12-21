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

function byDistance(a: CandidateRow, b: CandidateRow): number {
  return a.skeleton_distance_bp! - b.skeleton_distance_bp! || safeId(a.line_id) - safeId(b.line_id);
}

// Each half returns its best 100 distinct lines. Any discarded line already
// trails 100 different lines in that half and cannot enter the global 100.
async function nearest(pool: Pick<Pool, 'query'>, keys: string[], version: number, id: number) {
  const query = (batch: string[]) => pool.query<CandidateRow>(sql.c_skeleton, [batch, version, id]);
  if (keys.length < 4) return (await query(keys)).rows;
  const mid = Math.ceil(keys.length / 2);
  const [left, right] = await Promise.all([query(keys.slice(0, mid)), query(keys.slice(mid))]);
  const best = new Map(left.rows.map(row => [row.line_id, row]));
  for (const row of right.rows) {
    const existing = best.get(row.line_id);
    // The earlier variant wins equal distances.
    if (!existing || byDistance(row, existing) < 0) {
      best.set(row.line_id, { ...row, variant_index: row.variant_index! + mid });
    }
  }
  return [...best.values()].sort(byDistance).slice(0, 100);
}

/** C15. Each statement can use a different backend connection. Promise.all retains A–E order regardless of finish time. */
export async function fetchCandidates(
  pool: Pick<Pool, 'query'>, plan: QueryPlanInput, version: number, editionId: number,
  { openingPrefixes = true } = {},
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
  if (plan.fuzzy_enabled && skeletons.length) {
    const [first, second] = plan.tokens;
    const roman = first?.script === 'latin' && !second && first.text.length >= 7 &&
      first.text.length <= 24 && skeletons[0]!.length <= 6 ? first.text.toLowerCase() : null;
    const tamil = first?.script === 'tamil' && first.text.length >= 4 &&
      second?.script === 'latin' && second.text.length >= 4 && plan.tokens.length === 2 ? first.text : null;
    const id = safeId(editionId);
    const knn = nearest(pool, skeletons, version, id);
    if (openingPrefixes && (roman || tamil)) {
      const stems = plan.skeleton_variants.flatMap(v => {
        const key = v.tokens[1]?.skeleton;
        if (!key) return [];
        const stem = key.replace(/a$/, '');
        // A final typed e can be the first half of ee, which folds to i.
        return key.endsWith('e') ? [stem, key.slice(0, -1) + 'i'] : [stem];
      }).filter(s => s.length >= 3).map(wrap);
      branches.push(Promise.all([
        knn,
        pool.query<CandidateRow>(sql.c_opening, [skeletons[0], version, id, roman, tamil, stems]),
      ]).then(([nearestRows, openings]) => {
        // Retain KNN's best variant for duplicates. Reserve at most eight
        // literal slots without displacing any exact distance-zero match.
        const existing = new Set(nearestRows.map(row => row.line_id));
        const extra = openings.rows.filter(row => !existing.has(row.line_id));
        const rows = [...nearestRows, ...extra];
        const priority = (row: CandidateRow) => row.skeleton_distance_bp === 0 ? 0 : extra.includes(row) ? 1 : 2;
        rows.sort((a, b) => priority(a) - priority(b));
        let literal = 0;
        return rows.filter(row => row.variant_index !== 0 || ++literal <= 50).slice(0, 100)
          .sort(byDistance).map(candidate);
      }));
    } else branches.push(knn.then(rows => rows.map(candidate)));
  }
  // An unassigned Tamil scalar in an imported word can split it into
  // two searchable fragments without a real word boundary.
  const joinedTamil = plan.tamil_only && plan.fragments.length === 2 &&
    /^[\u0B80-\u0BFF]+$/u.test(plan.original.trim()) && (compact[0]?.length ?? 0) >= 8;
  if (plan.fragments.length >= 2 && !joinedTamil) {
    const cp = plan.fragments.map(f => f.compact === null ? null : wrap(f.compact));
    const sp = plan.fragments.map(f => plan.fuzzy_enabled && long(f.skeleton) ? wrap(f.skeleton) : null);
    if (cp.every((p, i) => p !== null || sp[i] !== null)) run(sql.d_song, cp, sp);
  }
  if (plan.fragments.length === 1 || joinedTamil) {
    const f = plan.fragments[0]!;
    const key = plan.tamil_only ? compact[0] : f.skeleton;
    if ((plan.tamil_only || plan.fuzzy_enabled) && key && key.length >= 8) {
      const left = wrap(key.slice(0, 3));
      const right = wrap(key.slice(-3));
      const id = safeId(editionId);
      const args = plan.tamil_only
        ? [left, version, id, right, null, null, key]
        : [null, version, id, null, left, right, key];
      branches.push(pool.query<CandidateRow>(sql.d_boundary, args).then(({ rows }) => rows.map(candidate)));
    }
  }
  run(sql.e_alias, plan.tamil_only ? compact.map(wrap) : [], skeletons.filter(long).map(wrap));
  return (await Promise.all(branches)).flat();
}
