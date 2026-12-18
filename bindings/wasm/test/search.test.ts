// T3.7: WASM search exports, C12 span input, bundle digest and rank inputs
// (C1, C4, C8–C10, C12, C13, C18).
//
// All golden values come from contracts.md or fixtures/queries/v1.jsonl,
// never from implementation output.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

import {
  BUNDLE_SHA256,
  RULES_VERSION,
  type ByteSpan,
  type Candidate,
  type InputSpan,
  type JsonSpan,
  type LineKeys,
  type QueryPlan,
  type QueryPlanInput,
  type Result,
  type TermStats,
  type Verified,
  lineKeys,
  planQuery,
  prepareTermStats,
  rank,
  songTerms,
  verify,
} from '../ts/index.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const OPENING_LINE = 'முத்தைத்தரு பத்தித் திருநகை';
const EMPTY_STATS: TermStats = { song_count: 0, terms: [] };

type QueryFixtureLine = {
  id: string;
  query: string;
  stats: TermStats;
  expect?: QueryPlan<ByteSpan>;
  expect_error?: string;
};

function queryFixtures(): QueryFixtureLine[] {
  const path = join(ROOT, 'fixtures', 'queries', 'v1.jsonl');
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as QueryFixtureLine);
}

function loadQueryFixture(id: string): QueryPlan<ByteSpan> {
  for (const parsed of queryFixtures()) {
    if (parsed.id === id && parsed.expect !== undefined) {
      return parsed.expect;
    }
  }
  throw new Error(`fixture ${id} not found`);
}

function c18CandidateC(): Candidate {
  return {
    line_id: 6001,
    song_id: 6,
    song_number: '6',
    line_no: 1,
    source_revision: 1,
    original_text: OPENING_LINE,
    keys: {
      normalized: OPENING_LINE,
      compact_ascii: 'muttYttarupattittirunakY',
      roman_key: 'muththaiththaru paththith thirunagai',
      roman_skeleton: 'mutaitarupatitirunakai',
    },
    branch: 'c',
    skeleton_distance_bp: 714,
    variant_index: 0,
    alias: null,
  };
}

function c18CandidateE(span: InputSpan, originalText: string = OPENING_LINE): Candidate {
  return {
    ...c18CandidateC(),
    original_text: originalText,
    branch: 'e',
    skeleton_distance_bp: null,
    variant_index: null,
    alias: {
      alias_id: 9,
      span,
      matched_by: 'skeleton',
    },
  };
}

describe('T3.7 search exports: core acceptance tests', () => {
  test('lineKeys golden for opening line', () => {
    // C5–C7, C9, C18 goldens for `முத்தைத்தரு பத்தித் திருநகை`.
    const r: Result<LineKeys> = lineKeys(OPENING_LINE, 1);
    expect(r).toEqual({
      ok: true,
      value: {
        normalized: 'முத்தைத்தரு பத்தித் திருநகை',
        compact_ascii: 'muttYttarupattittirunakY',
        roman_key: 'muththaiththaru paththith thirunagai',
        roman_skeleton: 'mutaitarupatitirunakai',
      },
    });
  });

  test('planQuery golden skeleton for muthai tharu pathi', () => {
    // C8 / C18 wire format example, with boundary UTF-16 token spans.
    const r: Result<QueryPlan> = planQuery('muthai tharu pathi', 1, EMPTY_STATS);
    expect(r).toEqual({
      ok: true,
      value: {
        rules_version: 1,
        original: 'muthai tharu pathi',
        normalized: 'muthai tharu pathi',
        scripts: ['latin'],
        tokens: [
          { text: 'muthai', script: 'latin', span: { start: 0, end: 6, unit: 'utf16' } },
          { text: 'tharu', script: 'latin', span: { start: 7, end: 12, unit: 'utf16' } },
          { text: 'pathi', script: 'latin', span: { start: 13, end: 18, unit: 'utf16' } },
        ],
        tamil_only: false,
        literal: null,
        compact_patterns: [],
        skeleton_variants: [
          {
            text: 'mutaitarupati',
            cost: 0,
            kind: 'literal',
            tokens: [
              { text: 'muthai', compact: null, skeleton: 'mutai', source_tokens: { start: 0, end: 1 } },
              { text: 'tharu', compact: null, skeleton: 'taru', source_tokens: { start: 1, end: 2 } },
              { text: 'pathi', compact: null, skeleton: 'pati', source_tokens: { start: 2, end: 3 } },
            ],
          },
          {
            text: 'mutetarupati',
            cost: 300,
            kind: 'spelling',
            tokens: [
              { text: 'muthe', compact: null, skeleton: 'mute', source_tokens: { start: 0, end: 1 } },
              { text: 'tharu', compact: null, skeleton: 'taru', source_tokens: { start: 1, end: 2 } },
              { text: 'pathi', compact: null, skeleton: 'pati', source_tokens: { start: 2, end: 3 } },
            ],
          },
        ],
        fragments: [
          { token_index: 0, compact: null, skeleton: 'mutai', idf_bp: 10000, ubiquitous: false },
          { token_index: 1, compact: null, skeleton: 'taru', idf_bp: 10000, ubiquitous: false },
          { token_index: 2, compact: null, skeleton: 'pati', idf_bp: 10000, ubiquitous: false },
        ],
        stats_song_count: 0,
        fuzzy_enabled: true,
        accept_threshold: 5000,
      },
    });
  });

  test('verify returns utf16 span 0..11 for முத்தைத் தரு', () => {
    // C4 golden: `முத்தைத்தரு` is bytes [0, 33) and UTF-16 [0, 11).
    // C10 / T3.6: `முத்தைத் தரு` matches at the Compact tier with CompactSubstring.
    const p = planQuery('முத்தைத் தரு', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const v: Result<Verified | null> = verify(p.value, OPENING_LINE);
    const expectedSpan: JsonSpan = { start: 0, end: 11, unit: 'utf16' };
    expect(v).toEqual({
      ok: true,
      value: {
        tier: 'compact',
        spans: [expectedSpan],
        evidence: ['compact_substring'],
      },
    });
  });

  test('verify accepts the plan exactly as planQuery returned it', () => {
    // C12: planQuery returns UTF-16 token spans; verify converts them back to bytes.
    // Include a non-BMP scalar (U+11FC0, 2 UTF-16 units vs 4 UTF-8 bytes) so
    // UTF-16 and byte offsets differ before the Tamil tokens.
    const p = planQuery('\u{11FC0} முத்தை தரு', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.tokens[0]?.span).toEqual({ start: 3, end: 9, unit: 'utf16' });
    expect(p.value.tokens[1]?.span).toEqual({ start: 10, end: 13, unit: 'utf16' });

    const v = verify(p.value, OPENING_LINE);
    expect(v).toEqual({
      ok: true,
      value: {
        tier: 'sandhi_rule',
        spans: [{ start: 0, end: 11, unit: 'utf16' }],
        evidence: ['gemination_variant'],
      },
    });
  });

  test('verify accepts a byte-span plan', () => {
    // Native JSON from fixtures/queries/v1.jsonl carries byte spans:
    // for `முத்தை தரு` (10 UTF-16 units), byte spans are [0, 18) and [19, 28).
    const nativeGemination: QueryPlanInput = loadQueryFixture('qry-001');
    expect(nativeGemination.tokens[0]?.span).toEqual({ start: 0, end: 18, unit: 'byte' });
    expect(verify(nativeGemination, OPENING_LINE)).toEqual({
      ok: true,
      value: {
        tier: 'sandhi_rule',
        spans: [{ start: 0, end: 11, unit: 'utf16' }],
        evidence: ['gemination_variant'],
      },
    });

    const nativeElision: QueryPlanInput = loadQueryFixture('qry-002');
    expect(nativeElision.tokens[0]?.span).toEqual({ start: 0, end: 27, unit: 'byte' });
    expect(verify(nativeElision, 'அத்திக்கிறை சத்திச் சரவண')).toEqual({
      ok: true,
      value: {
        tier: 'sandhi_rule',
        spans: [{ start: 0, end: 11, unit: 'utf16' }],
        evidence: ['elision_variant'],
      },
    });
  });

  test('verify agrees on every complete native plan and its UTF-16 equivalent', () => {
    let verified = 0;
    for (const { id, query, stats, expect: native } of queryFixtures()) {
      if (!native) continue;
      const planned = planQuery(query, RULES_VERSION, stats);
      expect(planned.ok, id).toBe(true);
      if (!planned.ok) continue;
      const byteResult = verify(native, query);
      expect(byteResult.ok, id).toBe(true);
      expect(verify(planned.value, query), id).toEqual(byteResult);
      verified++;
    }
    expect(verified).toBeGreaterThanOrEqual(43);
  });

  test('query fixture byte offsets map to JS indices in the original input', () => {
    // Independent of the Rust conversion shared by the two parity adapters.
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    for (const { id, query, stats, expect: native, expect_error } of queryFixtures()) {
      const result = planQuery(query, 1, stats);
      if (expect_error) {
        expect(result, id).toMatchObject({ ok: false, error: { code: expect_error } });
        continue;
      }
      expect(result.ok, id).toBe(true);
      // C17 allows partial expectations. Check every supplied token span.
      if (!result.ok || !native?.tokens) continue;
      const bytes = Buffer.from(query);
      const offset = (i: number) => decoder.decode(bytes.subarray(0, i)).length;
      expect(result.value.tokens, id).toHaveLength(native.tokens.length);
      native.tokens.forEach(({ span }, index) => {
        if (!span) return;
        expect(result.value.tokens[index]?.span, id).toEqual({
          start: offset(span.start), end: offset(span.end), unit: 'utf16',
        });
      });
    }
  });

  test('span unit other than byte or utf16 gives InvalidInput', () => {
    const p = planQuery('முத்தை தரு', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    for (const badUnit of ['scalar', 'char', 'utf8', '']) {
      const badPlan = structuredClone(p.value) as unknown as {
        tokens: { span: { unit: string } }[];
      };
      badPlan.tokens[0]!.span.unit = badUnit;

      for (const r of [
        verify(badPlan as unknown as QueryPlanInput, OPENING_LINE),
        rank(badPlan as unknown as QueryPlanInput, []),
      ]) {
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.error.code).toBe('InvalidInput');
          expect(typeof r.error.message).toBe('string');
        }
      }

      // C12: a bad unit on a candidate alias span also gives InvalidInput.
      const badCand = c18CandidateE({ start: 0, end: 11, unit: badUnit as 'utf16' });
      const rr = rank(p.value, [badCand]);
      expect(rr.ok).toBe(false);
      if (!rr.ok) {
        expect(rr.error.code).toBe('InvalidInput');
        expect(typeof rr.error.message).toBe('string');
      }
    }
  });

  test('token utf16 offset inside a surrogate pair gives InvalidInput', () => {
    // U+11FC0 occupies UTF-16 code units 0 and 1; offset 1 splits the surrogate pair.
    const p = planQuery('\u{11FC0} தரு', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    const badSpans: JsonSpan[] = [
      { start: 1, end: 6, unit: 'utf16' }, // start inside surrogate pair
      { start: 0, end: 1, unit: 'utf16' }, // end inside surrogate pair
      { start: 0, end: 99, unit: 'utf16' }, // past end of original
      { start: 5, end: 3, unit: 'utf16' }, // reversed utf16 span
    ];
    for (const badSpan of badSpans) {
      const badPlan = structuredClone(p.value);
      badPlan.tokens[0]!.span = badSpan;
      for (const r of [verify(badPlan, OPENING_LINE), rank(badPlan, [])]) {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe('InvalidInput');
      }
    }
  });

  test('BUNDLE_SHA256 is 64 hex chars', () => {
    expect(BUNDLE_SHA256).toMatch(/^[0-9a-f]{64}$/);
    const bundleBytes = readFileSync(join(ROOT, 'resources', 'rules', 'v1', 'bundle.toml'));
    const expectedDigest = createHash('sha256').update(bundleBytes).digest('hex');
    expect(BUNDLE_SHA256).toBe(expectedDigest);
  });
});

describe('T3.7 search exports: contract edge cases and C12 safety', () => {
  test('songTerms deduplicates, sorts by scalar order, skips >512-byte tokens, and enforces 65536-byte cap', () => {
    // Song 6 lyric lines from the sample edition (phases.md T0.3) plus mixed Latin/digits.
    const lines = [
      OPENING_LINE,
      'அத்திக்கிறை சத்திச் சரவண',
      'பெருமாளே temple 123 பெருமாளே',
    ];
    const r = songTerms(lines, RULES_VERSION);
    expect(r).toEqual({
      ok: true,
      value: [
        'அத்திக்கிறை',
        'சத்திச்',
        'சரவண',
        'திருநகை',
        'பத்தித்',
        'பெருமாளே',
        'முத்தைத்தரு',
      ],
    });

    // C1: tokens over 512 bytes are omitted from song_terms (`க` is 3 bytes; 171 * 3 = 513 bytes).
    const over512 = 'க'.repeat(171);
    const exact510 = 'க'.repeat(170);
    expect(songTerms([`${over512} ${exact510}`], 1)).toEqual({
      ok: true,
      value: [exact510],
    });

    // C1 / C9: total input over 65,536 bytes fails with InputTooLarge.
    const bigLine = 'a'.repeat(4096);
    const sixteenLines = Array.from({ length: 16 }, () => bigLine); // exactly 65,536 bytes
    expect(songTerms(sixteenLines, 1)).toEqual({ ok: true, value: [] });
    expect(songTerms([...sixteenLines, 'a'], 1)).toEqual({
      ok: false,
      error: { code: 'InputTooLarge', bytes: 65537 },
    });
  });

  test('lineKeys enforces 4096-byte cap and rules version', () => {
    expect(lineKeys('a'.repeat(4096), 1).ok).toBe(true);
    expect(lineKeys('a'.repeat(4097), 1)).toEqual({
      ok: false,
      error: { code: 'InputTooLarge', bytes: 4097 },
    });
    expect(lineKeys(OPENING_LINE, 2)).toEqual({
      ok: false,
      error: { code: 'UnknownRulesVersion', version: 2 },
    });
  });

  test('planQuery propagates TermStats IDF, StatsInvalid, QueryTooLong, EmptyQuery and UnknownRulesVersion', () => {
    // C18 TermStats example: N = 5, பெருமாளே df = 5 (idf 0, ubiquitous), பள்ளி df = 1 (idf 8000, not ubiquitous).
    const stats: TermStats = {
      song_count: 5,
      terms: [
        ['பெருமாளே', 5],
        ['பள்ளி', 1],
      ],
    };
    const p = planQuery('பெருமாளே பள்ளி', 1, stats);
    expect(p.ok).toBe(true);
    if (p.ok) {
      expect(p.value.stats_song_count).toBe(5);
      expect(p.value.fragments).toEqual([
        { token_index: 0, compact: 'perumALE', skeleton: 'perumale', idf_bp: 0, ubiquitous: true },
        { token_index: 1, compact: 'paLLi', skeleton: 'pali', idf_bp: 8000, ubiquitous: false },
      ]);
    }

    // C10 / C12: df == 0 or df > N gives StatsInvalid (not InvalidInput).
    expect(planQuery('பள்ளி', 1, { song_count: 5, terms: [['பள்ளி', 0]] })).toEqual({
      ok: false,
      error: { code: 'StatsInvalid' },
    });
    expect(planQuery('பள்ளி', 1, { song_count: 5, terms: [['பள்ளி', 6]] })).toEqual({
      ok: false,
      error: { code: 'StatsInvalid' },
    });

    expect(planQuery('a'.repeat(201), 1, EMPTY_STATS)).toEqual({
      ok: false,
      error: { code: 'QueryTooLong', scalars: 201 },
    });
    expect(planQuery('   \u200B  ', 1, EMPTY_STATS)).toEqual({
      ok: false,
      error: { code: 'EmptyQuery' },
    });
    expect(planQuery('பள்ளி', 2, EMPTY_STATS)).toEqual({
      ok: false,
      error: { code: 'UnknownRulesVersion', version: 2 },
    });
  });

  test('verify and rank reject a plan for an unknown rules version', () => {
    const future = { ...loadQueryFixture('qry-001'), rules_version: 2 };
    const expected = { ok: false, error: { code: 'UnknownRulesVersion', version: 2 } };
    expect(verify(future, OPENING_LINE)).toEqual(expected);
    expect(rank(future, [])).toEqual(expected);
  });

  test('enum fields in plans and candidates must be strings', () => {
    const plan = loadQueryFixture('qry-001');
    const invalid = { ok: false, error: { code: 'InvalidInput' } };
    const scripts = [{ tamil: null }] as unknown as QueryPlan['scripts'];
    expect(verify({ ...plan, scripts }, OPENING_LINE)).toMatchObject(invalid);
    const variant = { ...plan.compact_patterns[0]!, kind: { literal: null } };
    const compact_patterns = [variant] as unknown as QueryPlan['compact_patterns'];
    expect(verify({ ...plan, compact_patterns }, OPENING_LINE)).toMatchObject(invalid);
    const candidate = c18CandidateE({ start: 0, end: 33, unit: 'byte' });
    const branch = { e: null } as unknown as Candidate['branch'];
    expect(rank(plan, [{ ...candidate, branch }])).toMatchObject(invalid);
    Object.assign(candidate.alias!, { matched_by: { skeleton: null } });
    expect(rank(plan, [candidate])).toMatchObject(invalid);
  });

  test('verify handles decomposed+ZWJ UTF-16 spans, non-matches (null), and bad byte token spans', () => {
    // Review focus #1: `க\u0BC6\u200D\u0BBEடு முருகா` -> `கொடு` spans 6 UTF-16 code units [0, 6).
    const p = planQuery('கொடு', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(verify(p.value, 'க\u0BC6\u200D\u0BBEடு முருகா')).toEqual({
      ok: true,
      value: {
        tier: 'exact_normalized',
        spans: [{ start: 0, end: 6, unit: 'utf16' }],
        evidence: ['literal_substring'],
      },
    });

    // Review focus #2: mixed query never reaches verified tiers -> value is null.
    const mixed = planQuery('muthai தரு', 1, EMPTY_STATS);
    expect(mixed.ok).toBe(true);
    if (mixed.ok) {
      expect(verify(mixed.value, OPENING_LINE)).toEqual({ ok: true, value: null });
    }

    // Byte token spans that split a UTF-8 char, exceed original.len(), or have start > end -> InvalidInput.
    const nativePlan = loadQueryFixture('qry-001');
    for (const badByteSpan of [
      { start: 1, end: 18, unit: 'byte' as const }, // mid-UTF-8 scalar
      { start: 0, end: 17, unit: 'byte' as const }, // mid-UTF-8 scalar
      { start: 0, end: 99, unit: 'byte' as const }, // past end of original
      { start: 18, end: 0, unit: 'byte' as const }, // start > end
    ]) {
      const copy = structuredClone(nativePlan);
      copy.tokens[0]!.span = badByteSpan;
      const r = verify(copy, OPENING_LINE);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('InvalidInput');
    }
  });

  test('rank accepts byte and UTF-16 candidates and rejects unsafe IDs', () => {
    const p = planQuery('muthai tharu pathi', 1, EMPTY_STATS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    expect(rank(p.value, [])).toEqual({
      ok: true, value: { status: 'no_confident_match', results: [], songs: [], suggestions: [] },
    });

    // C12: valid Branch C, byte-span Branch E, utf16-span Branch E, AND unconvertible
    // utf16 alias spans (inside surrogate pair or past end) are accepted without error
    // by the input adapter. The invalid spans cannot qualify for the alias tier.
    const candidates: Candidate[] = [
      c18CandidateC(),
      c18CandidateE({ start: 0, end: 33, unit: 'byte' }),
      c18CandidateE({ start: 0, end: 11, unit: 'utf16' }),
      c18CandidateE({ start: 1, end: 3, unit: 'utf16' }, '\u{11FC0}த'), // start inside surrogate pair
      c18CandidateE({ start: 0, end: 999, unit: 'utf16' }), // past end in UTF-16
      c18CandidateE({ start: 5, end: 2, unit: 'byte' }), // reversed alias byte span
    ];
    for (const candidate of candidates) expect(rank(p.value, [candidate]).ok).toBe(true);

    // General conventions: adapters reject i64 IDs above 2^53 - 1.
    const unsafeId = c18CandidateC();
    unsafeId.line_id = 2 ** 53;
    const r = rank(p.value, [unsafeId]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('InvalidInput');
  });

  test('lone surrogates never throw across all search exports', () => {
    const lone = '\uD800முத்தை\uDC00';
    expect(() => lineKeys(lone, 1)).not.toThrow();
    expect(lineKeys(lone, 1).ok).toBe(true);

    expect(() => songTerms([lone, '\uDFFFதமிழ்'], 1)).not.toThrow();
    expect(songTerms([lone, '\uDFFFதமிழ்'], 1).ok).toBe(true);

    const p = planQuery(lone, 1, { song_count: 1, terms: [[lone, 1]] });
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    expect(() => verify(p.value, lone)).not.toThrow();
    expect(verify(p.value, lone).ok).toBe(true);

    expect(() => rank(p.value, [c18CandidateE({ start: 0, end: 1, unit: 'utf16' }, lone)])).not.toThrow();
    expect(rank(p.value, [c18CandidateE({ start: 0, end: 1, unit: 'utf16' }, lone)]).ok).toBe(true);
  });

  test('invalid nesting is rejected before traversing shared subtrees', () => {
    let reads = 0;
    const leaf = { get text() { reads++; return 'x'; } };
    const nested = Array(8).fill(Array(8).fill(leaf));
    const invalid = { ok: false, error: { code: 'InvalidInput' } };
    const plan = loadQueryFixture('qry-001');
    expect(songTerms(nested, 1)).toMatchObject(invalid);
    expect(planQuery('abc', 1, { song_count: 1, terms: nested })).toMatchObject(invalid);
    expect(verify({ ...plan, scripts: nested }, OPENING_LINE)).toMatchObject(invalid);
    expect(rank(plan, nested)).toMatchObject(invalid);
    expect(reads).toBe(0);
  });

  test('hostile JS values never throw in any argument position (C12)', () => {
    const validPlanRes = planQuery('முத்தை தரு', 1, EMPTY_STATS);
    expect(validPlanRes.ok).toBe(true);
    if (!validPlanRes.ok) return;
    const validPlan = validPlanRes.value;

    const cyclicArr: unknown[] = [];
    cyclicArr.push(cyclicArr);

    const cyclicObj: Record<string, unknown> = { song_count: 1 };
    cyclicObj['terms'] = cyclicObj;

    const { proxy: revoked, revoke } = Proxy.revocable({ song_count: 0, terms: [] }, {});
    revoke();

    const { proxy: revokedArr, revoke: revokeArr } = Proxy.revocable([], {});
    revokeArr();
    // An unrevoked proxy whose target is a revoked array proxy (exercises Array.isArray trap).
    const nestedRevoked = new Proxy(revokedArr, {
      ownKeys() {
        return [];
      },
    });

    const hostileError = new Proxy(
      {},
      {
        get() {
          throw new Error('error formatting trap');
        },
      },
    );

    const trappingProxy = new Proxy(
      {},
      {
        get() {
          throw hostileError;
        },
        ownKeys() {
          throw hostileError;
        },
        getOwnPropertyDescriptor() {
          throw hostileError;
        },
        getPrototypeOf() {
          throw hostileError;
        },
      },
    );

    const throwingGetter = {
      song_count: 0,
      get terms(): never {
        throw hostileError;
      },
    };

    const hostiles: unknown[] = [
      undefined,
      null,
      true,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      1n,
      Symbol('x'),
      () => {},
      cyclicArr,
      cyclicObj,
      revoked,
      nestedRevoked,
      trappingProxy,
      throwingGetter,
    ];

    for (const h of hostiles) {
      const checks: (() => Result<unknown>)[] = [
        () => lineKeys(h as string, 1),
        () => lineKeys(OPENING_LINE, h as number),
        () => songTerms(h as string[], 1),
        () => songTerms([h as string], 1),
        () => songTerms([OPENING_LINE], h as number),
        () => planQuery(h as string, 1, EMPTY_STATS),
        () => planQuery('muthai', h as number, EMPTY_STATS),
        () => planQuery('muthai', 1, h as TermStats),
        () => prepareTermStats(h as TermStats),
        () => verify(h as QueryPlanInput, OPENING_LINE),
        () => verify(validPlan, h as string),
        () => rank(h as QueryPlanInput, []),
        () => rank(validPlan, h as Candidate[]),
        () => rank(validPlan, [h as Candidate]),
      ];

      for (const call of checks) {
        expect(call).not.toThrow();
        const res = call();
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.code).toBe('InvalidInput');
          expect(typeof res.error.message).toBe('string');
        }
      }
    }
  });
});

test('prepared statistics preserve planning and isolate refreshes and editions', () => {
  const prepare = (input: TermStats) => {
    const result = prepareTermStats(input);
    if (!result.ok) throw new Error(result.error.code);
    return result.value;
  };
  expect(prepareTermStats({ song_count: 1, terms: [['abc', 2]] })).toMatchObject({
    ok: false, error: { code: 'StatsInvalid' },
  });
  const stats: TermStats = { song_count: 5, terms: [['முருகா', 1]] };
  const original = planQuery('முருகா', 1, stats);
  const snapshot = prepare(stats);
  stats.terms[0]![1] = 5;
  const refreshed = prepare(stats);
  expect(planQuery('முருகா', 1, snapshot)).toEqual(original);
  expect(planQuery('முருகா', 1, refreshed)).toEqual(planQuery('முருகா', 1, stats));
  expect(planQuery('முருகா', 1, refreshed)).not.toEqual(original);
  expect(planQuery('முருகா', 2, snapshot)).toEqual(planQuery('முருகா', 2, stats));
  expect(Object.isFrozen(snapshot.terms[0])).toBe(true);
});
