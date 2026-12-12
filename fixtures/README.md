# pg_tamil Test Fixtures

This directory holds independent, hand-derived test fixtures in the UTF-8 JSONL format specified in `specs/contracts.md` section **C17**.

## Files

### `fixtures/unicode/normalize.jsonl` (75 cases)

Exercises **C2 (Search normalization, version 1)** and its provenance-based `OffsetMap`.

Fields per JSONL line:
- `id` (`string`): unique case identifier (`norm-001`..`norm-075`).
- `rule` (`string`): C2 step or rule row exercised.
- `source` (`"hand"`): hand-derived directly from `specs/contracts.md`.
- `input` (`string`): raw UTF-8 input passed to `normalize(input, V1)`.
- `normalized` (`string`): expected `Normalized.text`.
- `ranges` (`array` of `{"normalized": [a, b], "original": [c, d]}`): half-open UTF-8 byte ranges checking `map.to_original_range(a..b) == c..d` (`a < b`). Empty (`[]`) when `normalized` is empty.

Coverage includes:
- Step 1 (NFC): already-composed Tamil, decomposed Tamil vowel signs (`ொ`, `ோ`, `ௌ`) and independent `ஔ`, Latin NFD (`cafe\u0301`), reordering with shared provenance (`x\u0315\u0300`), leading combining-mark segment reordering (`\u0315\u0300a`), separate NFC group boundaries, and consecutive decomposed signs.
- Step 2 (invisible removal): all six invisible scalars (`U+200B`, `U+200C`, `U+200D`, `U+00AD`, `U+FEFF`, `U+2060`), mid-word, consecutive, leading/trailing (excluded from provenance), and all-invisible input.
- Step 3 (second NFC pass): decomposed Tamil vowel signs and `ஔ` split by ZWJ/ZWNJ/multiple invisibles, Latin combining marks split by ZWJ, and combining-mark reordering across deleted ZWJ.
- Step 4 (Tamil folds): all five fold rows (`C+ா+ெ`, `C+ா+ே`, `C+ெ+bare ள`, `ஒ+bare ள`, `ஶ->ஸ`), `ஶ` as `C` with longest-first matching, `ள` as `C`, positive and negative bare-`ள` conditions (vowel signs, pulli, composed signs, `ஶ` fallback), single-pass left-to-right non-re-folding (`கெளெள`, `ஒளெள`, `கெளாெ`, `ஶெளெள`), non-consonant guards, fold after ZWJ removal, triggers at start/end, and all five consecutive.
- Step 5 (editorial punctuation): dot/`…` runs of length >= 2 (including mixed `.`/`…`, start/end trimmed, across deleted ZWSP, single `.`/`…` preserved), and `-`/`–`/`—` replaced only when immediately bounded on both sides by complete C3 Tamil letters (including pulli-ending letters, conjuncts, `ஃ`, after ZWJ removal; preserved for Latin, mixed scripts, start/end, double/spaced dashes, Tamil digits, `ௐ`, and adjacent stray marks).
- Step 6 (spaces): empty input, whitespace-only input, all listed space code points (`U+0009`, `U+000A`, `U+000D`, `U+00A0`, `U+2000`–`U+200A`, `U+202F`, `U+205F`, `U+3000`), run collapse (including with step-5 spaces), and end trimming.

### `fixtures/unicode/letters.jsonl` (51 cases)

Exercises **C3 (Tamil letters)** state machine and diagnostics.

Fields per JSONL line:
- `id` (`string`): unique case identifier (`let-001`..`let-051`).
- `rule` (`string`): C3 priority rule exercised.
- `source` (`"hand"`): hand-derived directly from `specs/contracts.md`.
- `input` (`string`): already-normalized UTF-8 input passed to `letters(normalized)`.
- `letters` (`array` of `string`): text of each `Letter` unit in order (`Other` units are omitted).
- `diagnostics` (`array` of `{"kind": "stray_mark", "byte_offset": n}`): stray-mark diagnostics with UTF-8 byte offsets into `input`.

Coverage includes:
- All four C3 golden values (`தமிழ்`, `க்ஷேத்ரம்`, `ஸ்ரீமுருகா`, `அஃது`).
- Rule 1 (`ஸ்ரீ`): standalone, end-of-word, consecutive, limits when followed by vowel sign, pulli, `U+0BD7`, or multiple marks, and near-misses (`ஸ்ர`, `ஸ்ரி`, `ஸ்ரா`).
- Rule 2 (`க்ஷ`): bare, pulli, vowel signs, start/end, consecutive, adjacent to `ஸ்ரீ`, limits when followed by a second vowel sign, pulli+sign, sign+pulli, or `U+0BD7`, and near-misses (`க்ஸ`, `கஷ`).
- Rule 3 (consonants): all 18 Tamil consonants, all 4 Grantha consonants (`ஜ`, `ஷ`, `ஸ`, `ஹ`), all 11 vowel signs + pulli, non-conjunct clusters, and two-mark/pulli/`U+0BD7` stray limits.
- Rule 4 (independent vowels and `ஃ`): all 12 independent vowels, standalone `ஃ`, and stray marks following vowels or `ஃ`.
- Rule 5 (stray marks): leading vowel sign, standalone pulli, standalone `U+0BD7`, consecutive stray marks, and stray marks after space, Latin, or `ௐ`.
- Rule 6 (`Other` units): empty input, spaces, Latin/ASCII digits/punctuation, `ௐ` (`U+0BD0`), Tamil digits (`U+0BE6`–`U+0BF2`), and Tamil symbols (`U+0BF3`–`U+0BFA`).

### `fixtures/unicode/tokens.jsonl` (42 cases)

Exercises **C4 (Scripts, tokens and spans)** tokenization over C2-normalized text with original-input byte spans.

Fields per JSONL line:
- `id` (`string`): unique case identifier (`tok-001`..`tok-042`).
- `rule` (`string`): C4 script class or normalization-interaction rule exercised.
- `source` (`"hand"`): hand-derived directly from `specs/contracts.md`.
- `input` (`string`): raw UTF-8 input passed to `tokenize(input, V1)`.
- `tokens` (`array` of native `Token` JSON): `{"text": string, "script": Script, "span": {"start": n, "end": m, "unit": "byte"}}`, where `text` is normalized (Latin case preserved) and `span` is a half-open UTF-8 byte range into the original `input`.

Coverage includes:
- Both C4 golden strings (`முத்தைத்தரு பத்தித் திருநகை` and `\u{11FC0}த`).
- Empty, all-invisible, whitespace-only, punctuation-only, and ellipsis-only inputs.
- Every C4 script class: `tamil` (letters and stray marks including `U+0BD7`), `tamil_digit` (`U+0BE6`–`U+0BF2`), `latin` (ASCII, Latin-1/Extended `U+00C0`–`U+024F` boundaries, case preservation, NFD recomposition, excluding `U+00D7` and `U+00F7`), `digit` (ASCII and non-ASCII Unicode `Nd` digits), `space` (C2 spaces and Unicode `White_Space` `U+2028`), `punct` (`P*`, `S*`, `U+00D7`, `U+00F7`, `U+0BF3`–`U+0BFA`, single `…`, non-Tamil `-`), and `other` (`ௐ`, supplementary plane `U+11FC0`, Devanagari/Greek/CJK runs).
- Mixed-script runs and C2 normalization interactions (mid-word ZWJ, leading/trailing trim exclusion, ZWJ-split decomposed vowel sign, Tamil folds, editorial dashes/ellipses, start/end triggers).

## Derivation and Escaping

Every expected output, diagnostic offset, and byte span was derived directly from `specs/contracts.md` sections **C2**, **C3**, **C4**, and **C17** without reading implementation code. Where sequences are visually confusable or invisible (such as decomposed vowel signs, `கெள` vs `கௌ`, `ஶ` vs `ஸ`, stray marks, combining marks, invisible format controls, non-ASCII spaces, or supplementary-plane scalars), strings are written with JSON `\uXXXX` escapes so the exact code points are unambiguous.

## Validation

Parse all JSONL files and verify required C17 fields:

```sh
python3 -I -c "import json,sys;[json.loads(l) for f in sys.argv[1:] for l in open(f)]" fixtures/unicode/*.jsonl
```
