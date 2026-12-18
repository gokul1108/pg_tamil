// @pg-tamil/wasm: typed API over the wasm-pack build in ../pkg (C1, C4, C8–C10, C12, C13, C18).
//
// Every function returns the C12 envelope and never throws, for any JS
// value input, lone surrogates and hostile proxies included. Output spans are
// UTF-16 code units into the text the caller passed in; `verify` and `rank`
// accept either `'byte'` or `'utf16'` spans on input (C12).

import wasm from '../pkg/pg_tamil_wasm.js';

export type ErrorCode =
  | 'EmptyQuery'
  | 'QueryTooLong'
  | 'InputTooLarge'
  | 'UnknownRulesVersion'
  | 'StatsInvalid'
  | 'InvalidInput';

export type WasmError = { code: ErrorCode | (string & {}); [k: string]: unknown };
export type Result<T> = { ok: true; value: T } | { ok: false; error: WasmError };

export type SpanUnit = 'byte' | 'utf16';
export type JsonSpan = { start: number; end: number; unit: 'utf16' };
export type ByteSpan = { start: number; end: number; unit: 'byte' };
export type InputSpan = { start: number; end: number; unit: SpanUnit };

export type Script = 'tamil' | 'latin' | 'digit' | 'tamil_digit' | 'punct' | 'space' | 'other';
export type Token<S = JsonSpan> = { text: string; script: Script; span: S };

export type LineKeys = {
  normalized: string;
  compact_ascii: string;
  roman_key: string;
  roman_skeleton: string;
};

export type TermStatsInput = {
  song_count: number;
  terms: [string, number][];
};
export type TermStats = TermStatsInput;

export type IndexRange = { start: number; end: number };
export type VariantKind = 'literal' | 'gemination' | 'elision' | 'spelling';

export type VariantToken = {
  text: string;
  compact: string | null;
  skeleton: string;
  source_tokens: IndexRange;
};

export type Variant = {
  text: string;
  cost: number;
  kind: VariantKind;
  tokens: VariantToken[];
};

export type Fragment = {
  token_index: number;
  compact: string | null;
  skeleton: string;
  idf_bp: number;
  ubiquitous: boolean;
};

export type QueryPlan<S = JsonSpan> = {
  rules_version: number;
  original: string;
  normalized: string;
  scripts: Script[];
  tokens: Token<S>[];
  tamil_only: boolean;
  literal: string | null;
  compact_patterns: Variant[];
  skeleton_variants: Variant[];
  fragments: Fragment[];
  stats_song_count: number;
  fuzzy_enabled: boolean;
  accept_threshold: number;
};

export type QueryPlanInput = QueryPlan<InputSpan>;

export type Branch = 'a' | 'b' | 'c' | 'd' | 'e';
export type AliasMatch = 'compact' | 'skeleton';

export type AliasHit<S = InputSpan> = {
  alias_id: number;
  span: S;
  matched_by: AliasMatch;
};

export type Candidate<S = InputSpan> = {
  line_id: number;
  song_id: number;
  song_number: string;
  line_no: number;
  source_revision: number;
  original_text: string;
  keys: LineKeys;
  branch: Branch;
  skeleton_distance_bp: number | null;
  variant_index: number | null;
  alias: AliasHit<S> | null;
};

export type CandidateInput = Candidate<InputSpan>;

export type Tier =
  | 'exact_original'
  | 'exact_normalized'
  | 'compact'
  | 'sandhi_rule'
  | 'alias'
  | 'approximate';

export type Evidence =
  | 'literal_substring'
  | 'compact_substring'
  | 'gemination_variant'
  | 'elision_variant'
  | 'approved_alias'
  | 'ordered_terms'
  | 'roman_skeleton'
  | 'token_coverage'
  | 'rare_term';

export type MatchKind =
  | 'literal'
  | 'compact'
  | 'sandhi'
  | 'alias'
  | 'transliteration'
  | 'cross_line';

export type Verified = {
  tier: Tier;
  spans: JsonSpan[];
  evidence: Evidence[];
};

export type RankedLine = {
  line_id: number;
  song_id: number;
  song_number: string;
  line_no: number;
  source_revision: number;
  tier: Tier;
  match_kind: MatchKind;
  score: number;
  spans: JsonSpan[];
  evidence: Evidence[];
};

export type RankedSong = {
  song_id: number;
  song_number: string;
  score: number;
  match_kind: MatchKind;
  supporting_line_ids: number[];
  supporting_line_nos: number[];
};

export type RankStatus = 'ok' | 'no_confident_match';

export type Ranking = {
  status: RankStatus;
  results: RankedLine[];
  songs: RankedSong[];
  suggestions: RankedLine[];
};

/** The rules version this build implements (C1). */
export const RULES_VERSION: number = wasm.rulesVersion();

/** SHA-256 hex digest of the rules bundle (C13). */
export const BUNDLE_SHA256: string = wasm.bundleSha256();

/** C2 search normalization of `text` under rules `version`. */
export function normalize(text: string, version: number): Result<string> {
  return wasm.normalize(text, version) as Result<string>;
}

/** C3 letters of already-normalized `text`: the texts of its `Letter` units. */
export function letters(text: string): Result<string[]> {
  return wasm.letters(text) as Result<string[]>;
}

/** C4 tokens of `text`, with UTF-16 spans into `text` itself. */
export function tokenize(text: string, version: number): Result<Token[]> {
  return wasm.tokenize(text, version) as Result<Token[]>;
}

// Only explicit, deeply immutable snapshots may reuse a prepared planner.
// Ordinary planQuery inputs remain mutable and are validated on every call.
const prepared = new WeakMap<TermStats, InstanceType<typeof wasm.PreparedStats>>();

export function prepareTermStats(stats: TermStats): Result<TermStats> {
  try {
    const snapshot = structuredClone(stats);
    const planner = new wasm.PreparedStats(snapshot);
    const validation = planner.validation() as Result<void>;
    if (!validation.ok) {
      planner.free();
      return validation;
    }
    for (const pair of snapshot.terms) Object.freeze(pair);
    Object.freeze(snapshot.terms);
    Object.freeze(snapshot);
    prepared.set(snapshot, planner);
    return { ok: true, value: snapshot };
  } catch {
    return { ok: false, error: { code: 'InvalidInput', message: 'Invalid statistics snapshot' } };
  }
}

/** C8 query plan for `query`, with UTF-16 token spans into `original`. */
export function planQuery(query: string, version: number, stats: TermStatsInput): Result<QueryPlan> {
  const planner = prepared.get(stats);
  if (planner) return planner.plan(query, version) as Result<QueryPlan>;
  return wasm.planQuery(query, version, stats) as Result<QueryPlan>;
}

/** C9 derived keys (`normalized`, `compact_ascii`, `roman_key`, `roman_skeleton`) of one line. */
export function lineKeys(line: string, version: number): Result<LineKeys> {
  return wasm.lineKeys(line, version) as Result<LineKeys>;
}

/** C9 deduplicated, scalar-sorted normalized Tamil tokens of a song's lyric lines. */
export function songTerms(lines: string[], version: number): Result<string[]> {
  return wasm.songTerms(lines, version) as Result<string[]>;
}

/** C10 verified-tier match against `originalLine`, accepting `'byte'` or `'utf16'` plan spans. */
export function verify(planJson: QueryPlanInput, originalLine: string): Result<Verified | null> {
  return wasm.verify(planJson, originalLine) as Result<Verified | null>;
}

/** C10 candidate ranking, accepting `'byte'` or `'utf16'` spans. */
export function rank(planJson: QueryPlanInput, candidates: CandidateInput[]): Result<Ranking> {
  return wasm.rank(planJson, candidates) as Result<Ranking>;
}
