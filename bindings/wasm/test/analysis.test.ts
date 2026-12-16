// T2.1: WASM analysis exports (C1–C4, C12, C18).
//
// Golden values come from contracts.md, never from implementation output:
// - the golden line and its spans are the C4 golden;
// - the letters are the C3 golden table;
// - the error envelope shape is C12 / C18;
// - the remaining span values are derived by hand from the C2 and C4 rules,
//   as noted on each test.

import { describe, expect, test } from 'vitest';

import { BUNDLE_SHA256, RULES_VERSION, letters, normalize, tokenize } from '../ts/index.ts';

// C4 golden: `முத்தைத்தரு` is UTF-16 [0, 11) and `முத்தைத்தரு பத்தித்` is [0, 19).
const GOLDEN_LINE = 'முத்தைத்தரு பத்தித் திருநகை';

// Lone UTF-16 surrogates: not valid Unicode, but legal JS strings.
const LONE_SURROGATE_INPUTS = ['\uD800', '\uDC00', 'த\uD800மி', '\uDFFF\uD800', 'a\uD83D', '\uDE00b'];

describe('analysis exports', () => {
  test('tokenize returns utf16 spans for the golden line', () => {
    const r = tokenize(GOLDEN_LINE, 1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]).toEqual({ text: 'முத்தைத்தரு', script: 'tamil', span: { start: 0, end: 11, unit: 'utf16' } });
    // C4: the second token ends where `முத்தைத்தரு பத்தித்` ends (19), after one space (11).
    expect(r.value[1]).toEqual({ text: 'பத்தித்', script: 'tamil', span: { start: 12, end: 19, unit: 'utf16' } });
    expect(r.value).toHaveLength(3);
    for (const t of r.value) expect(t.span.unit).toBe('utf16');
  });

  test('version 2 returns error envelope UnknownRulesVersion', () => {
    // C12 / C18: `{"ok": false, "error": {"code": "<PascalCase>", …snake_case fields}}`.
    const expected = { ok: false, error: { code: 'UnknownRulesVersion', version: 2 } };
    expect(tokenize(GOLDEN_LINE, 2)).toEqual(expected);
    expect(normalize(GOLDEN_LINE, 2)).toEqual(expected);
  });

  test('lone surrogate input does not throw', () => {
    for (const s of LONE_SURROGATE_INPUTS) {
      expect(() => normalize(s, 1)).not.toThrow();
      expect(() => letters(s)).not.toThrow();
      expect(() => tokenize(s, 1)).not.toThrow();
      expect(normalize(s, 1).ok).toBe(true);
      expect(letters(s).ok).toBe(true);
      expect(tokenize(s, 1).ok).toBe(true);
    }
    // Spans index the caller's string: `த` is UTF-16 unit 1 of '\uD800த'.
    const r = tokenize('\uD800த', 1);
    expect(r.ok && r.value.find((t) => t.script === 'tamil')?.span).toEqual({ start: 1, end: 2, unit: 'utf16' });
  });

  test('RULES_VERSION is 1', () => {
    expect(RULES_VERSION).toBe(1);
    // C13 / T3.7: BUNDLE_SHA256 carries the real SHA-256 hex digest of the v1 bundle.
    expect(BUNDLE_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('analysis exports, further contract checks', () => {
  test('letters matches the C3 golden table', () => {
    expect(letters('தமிழ்')).toEqual({ ok: true, value: ['த', 'மி', 'ழ்'] });
    expect(letters('க்ஷேத்ரம்')).toEqual({ ok: true, value: ['க்ஷே', 'த்', 'ர', 'ம்'] });
    expect(letters('ஸ்ரீமுருகா')).toEqual({ ok: true, value: ['ஸ்ரீ', 'மு', 'ரு', 'கா'] });
    expect(letters('அஃது')).toEqual({ ok: true, value: ['அ', 'ஃ', 'து'] });
  });

  test('normalize applies C2 (joiner removal and recomposition)', () => {
    // C2 step 3 example: `கெ‍ா` becomes `கொ`.
    expect(normalize('கெ‍ா', 1)).toEqual({ ok: true, value: 'கொ' });
    // C2 step 6: collapse and trim U+0020.
    expect(normalize('  அ   ஆ ', 1)).toEqual({ ok: true, value: 'அ ஆ' });
  });

  test('token spans index the original text, not the normalized text', () => {
    // C2 step 6 trims the two leading spaces; the token keeps its original
    // position: `தமிழ்` is 5 BMP scalars at UTF-16 [2, 7).
    expect(tokenize('  தமிழ்', 1)).toEqual({
      ok: true,
      value: [{ text: 'தமிழ்', script: 'tamil', span: { start: 2, end: 7, unit: 'utf16' } }],
    });
    // C4: U+11FC0 (Tamil Supplement, category No) is Other and takes 2 UTF-16
    // units; `த` follows it at [2, 3). Byte spans would be [0, 4) and [4, 7).
    expect(tokenize('\u{11FC0}த', 1)).toEqual({
      ok: true,
      value: [
        { text: '\u{11FC0}', script: 'other', span: { start: 0, end: 2, unit: 'utf16' } },
        { text: 'த', script: 'tamil', span: { start: 2, end: 3, unit: 'utf16' } },
      ],
    });
  });

  test('overlapping token spans are kept (CR-9)', () => {
    // C2 step 1: `a` U+0BCD U+0301 is one segment and one group; NFC composes
    // `á` and keeps the pulli, so both output scalars share provenance [0, 3)
    // in UTF-16. C4: `á` is Latin and the stray pulli is Tamil, two tokens
    // with the same span.
    expect(tokenize('á்', 1)).toEqual({
      ok: true,
      value: [
        { text: 'á', script: 'latin', span: { start: 0, end: 3, unit: 'utf16' } },
        { text: '்', script: 'tamil', span: { start: 0, end: 3, unit: 'utf16' } },
      ],
    });
  });

  test('a version that is not a u32 gives InvalidInput, never a coerced version', () => {
    for (const v of [1.5, -1, 2 ** 32 + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const r of [tokenize('அ', v), normalize('அ', v)]) {
        expect(r.ok).toBe(false);
        if (r.ok) continue;
        expect(r.error.code).toBe('InvalidInput');
        expect(typeof r.error.message).toBe('string');
      }
    }
  });

  test('a non-string text gives InvalidInput instead of throwing', () => {
    const bad = [undefined, null, 42, {}, ['அ']] as unknown as string[];
    for (const text of bad) {
      for (const r of [tokenize(text, 1), normalize(text, 1), letters(text)]) {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe('InvalidInput');
      }
    }
  });
});

// C12: exports never throw, even for version values whose inspection can
// throw (G1-style review finding on T2.1).
describe('hostile version arguments', () => {
  function hostileVersions(): [string, unknown][] {
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    const throwingTag = {
      get [Symbol.toStringTag]() {
        throw new Error('boom');
      },
    };
    const trapping = new Proxy(
      {},
      {
        get() {
          throw new Error('trap');
        },
        getPrototypeOf() {
          throw new Error('trap');
        },
      },
    );
    return [
      ['cyclic array', cyclic],
      ['revoked proxy', proxy],
      ['proxy with throwing traps', trapping],
      ['throwing Symbol.toStringTag', throwingTag],
      ['bigint', 1n],
      ['string', '1'],
    ];
  }

  for (const [name, version] of hostileVersions()) {
    test(`normalize and tokenize return InvalidInput for a ${name}`, () => {
      for (const fn of [normalize, tokenize]) {
        const r = fn('தமிழ்', version as number);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe('InvalidInput');
      }
    });
  }
});

test('the package imports by name', async () => {
  const pkg = await import('@pg-tamil/wasm');
  expect(pkg.RULES_VERSION).toBe(1);
  expect(pkg.tokenize('தமிழ்', 1)).toEqual({
    ok: true,
    value: [{ text: 'தமிழ்', script: 'tamil', span: { start: 0, end: 5, unit: 'utf16' } }],
  });
});
