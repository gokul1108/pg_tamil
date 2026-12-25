# pg_tamil | Shared contracts, rules version 1

**Status** Freeze candidate 6 (incorporates A1 rounds 1–6, CR-1 to CR-7) · **Local revision** CR-15 · **Owner** Orchestrator · **Changes** Only through a change request (`orchestration.md` §6)

This file is the single source of truth for every interface that more than one agent touches. A task's implementer may rely on anything written here. If code and this file disagree, the code is wrong. If this file is wrong, raise a change request; do not work around it.

Design rationale: [`../pg_tamil-architecture-plan.md`](../pg_tamil-architecture-plan.md). Its revision 0.3 notes list every deliberate departure. Section numbers (C1, C2, …) are referenced from `phases.md`.

[`reference/keys_oracle.py`](reference/keys_oracle.py) is a non-normative Python implementation of C5–C8: keys, a simplified C4 tokenizer, and the query variants with their per-variant tokens (`--plan-tokens`). Use it to produce golden values independently of the Rust code. Hand-derived adversarial fixtures are still required, because the oracle and this file share assumptions.

**General conventions**

- **"Scalar"** means a Unicode scalar value. **Byte offsets** are UTF-8 offsets.
- **Ranges are half-open.** Every pattern-matching rule is a single, left-to-right, non-overlapping pass, unless stated otherwise.
- **Integers only:** all intermediate arithmetic in scoring uses `u64`, and all division truncates toward zero.
- **JSON:** field names and enum values are `snake_case`. The one exception is error codes, which are the PascalCase variant names (C12). `Option::None` is `null`, and the field is always present. IDs (`i64`) are JSON numbers, and adapters reject IDs above 2^53 − 1. Canonical JSON (for parity) has keys sorted by code point, no insignificant whitespace, and no floats. C18 shows complete examples.
- **Span units in JSON.** There are two JSON layers:
  - **Native JSON** is the serde form of the Rust types. Rust tests and the fixtures under `fixtures/queries` and `fixtures/ranking` use it. Spans are `{"start", "end", "unit": "byte"}`.
  - **Boundary JSON** is the WASM, HTTP and parity output. Spans are `{"start", "end", "unit": "utf16"}`.

  Adapters convert spans with C4 `span::*`, and nothing else differs between the layers.
- **Floats** are forbidden in keys, plans, scores, spans and search output. Evaluation statistics (confidence intervals, κ, p-values) may use floats.

---

## C1. Versions, profiles and limits

| Item | Value |
|---|---|
| Rules version | `RulesVersion(1)`. Any other value gives `UnknownRulesVersion` |
| Profile | `"literature"` |
| Max query length | 200 scalars after trimming Unicode `White_Space`, checked before analysis → `QueryTooLong` |
| Empty query | No searchable Tamil or Latin token after normalization → `EmptyQuery` |
| Max document line | 4,096 bytes → `InputTooLarge` |
| Max document (song) | 65,536 bytes → `InputTooLarge` |
| Max term length for `term_stats` | 512 bytes; longer tokens are left out of `song_terms` |
| Alternatives per Latin token | 3 nonliteral alternatives |
| Whole-query variants per key kind | 8, including the literal |
| Spelling enumeration work cap | 64 states popped |
| Branch C per-variant fetch | `FETCH FIRST 60 ROWS WITH TIES`, then trimmed to 50 by `(distance_bp, line_id)` |
| Line budgets per branch | A: 2000 · B: 200 · C: 100 · D: 50 songs and 100 lines · E: 100 |
| Fuzzy minimum | `fuzzy_enabled` is false when the query has fewer than 3 Latin letters **and** fewer than 2 Tamil letters. Both are counted over the searchable tokens only (`plan.tokens`, C8), with Latin letters per C4 and Tamil letters per C3. Then Branch C and the skeleton patterns of Branch D are not run |
| Score scale | `0..=10000` |
| Acceptance threshold | 5000. When the literal `roman_skeleton` is shorter than 6 characters, 6500 |
| Ubiquitous term | A term in at least 5 songs and in more than 20% of them, tested as `df >= 5 && 5 * df > N` (CR-17) |

## C2. Search normalization, version 1

`normalize(input: &str, v: RulesVersion) -> Normalized { text: String, map: OffsetMap }`

Steps, in order:

1. **NFC** with `unicode-normalization`, pinned exactly in `Cargo.lock`.
2. **Remove invisible characters:** U+200B, U+200C, U+200D, U+00AD, U+FEFF and U+2060.
3. **NFC again**, so that a vowel sign split by a joiner recomposes. For example, `கெ\u{200D}ா` becomes `கொ`.
4. **Tamil folds.** Make one left-to-right pass. At each position try the patterns longest first. Emitted text is never folded again. Here **C** means any consonant in the C5 inventory or `ஶ` (U+0BB6), and a `ஶ` in C is emitted as `ஸ`. A **bare ள** means `ள` (U+0BB3) not followed by U+0BCD or by any C5 vowel sign.

   | Pattern | Output |
   |---|---|
   | C + `ா` + `ெ` | C + `ொ` |
   | C + `ா` + `ே` | C + `ோ` |
   | C + `ெ` + bare `ள` | C + `ௌ` |
   | `ஒ` + bare `ள` | `ஔ` |
   | `ஶ` (anywhere else) | `ஸ` |

   So `கெள` becomes `கௌ`, while `கெளி`, `கெள்` and `ஒளி` stay as they are.
5. **Editorial punctuation.**
   - A maximal run of 2 or more characters drawn from `.` and `…` (U+2026) becomes one U+0020. A single `…` or `.` stays.
   - Each `-`, `–` (U+2013) or `—` (U+2014) that has a complete Tamil letter (C3) immediately on both sides becomes U+0020.
6. **Spaces.** U+0009, U+000A, U+000D, U+00A0, U+2000–U+200A, U+202F, U+205F and U+3000 become U+0020. Collapse runs of U+0020 to one, and trim both ends. Only the listed scalars are replaced, and only U+0020 is collapsed and trimmed: other `White_Space` scalars, such as U+2028, are kept.

**Offset map, by provenance.** Every output scalar has a provenance: an interval of original bytes. Each step carries provenance forward as follows. Here *union* means the smallest interval that contains all the given intervals.

- **Step 1 and step 3 (NFC) work by group.**
  - Split the step's input into *segments*. A segment is one scalar with canonical combining class 0, followed by every immediately following scalar with a nonzero class. A leading run of nonzero-class scalars forms a segment of its own.
  - Merge segments into *groups*, left to right. Start a group with the first segment. Append the next segment B to the current group G when `NFC(G + B) ≠ NFC(G) + NFC(B)`. Otherwise B starts a new group.
  - For each group G: if `NFC(G)` equals G scalar for scalar, every output scalar keeps its own provenance. Otherwise every output scalar of `NFC(G)` gets one shared provenance, the union of the provenances of all of G's scalars. That union also covers characters deleted between them in step 2.
  - The NFC output of the whole string is the concatenation of `NFC(G)` over all groups.
- **Step 2.** Deleted scalars leave the string. The provenance of every other scalar is unchanged.
- **Step 4.** Each scalar emitted for a pattern gets the union of the provenances of the scalars the pattern matched.
- **Steps 5 and 6.** A replacement space gets the union of the provenances of the run or character it replaced. A collapsed space gets the union for its whole run.

Within a group with shared provenance, output scalars are indivisible. No boundary inside such a group maps to anything other than the group's start.

Example: `x\u{315}\u{300}` has original byte offsets 0, 1 and 3. NFC reorders it to `x\u{300}\u{315}`, so all three output scalars share provenance `[0,5)`.

- `to_original_range(a..b)` with `a < b` returns the minimum start through the maximum end of the provenances of the output scalars in `a..b`. Characters deleted outside those provenances (leading or trailing removals, trimmed space) are never included.
- `to_original(p)` for a single boundary:
  - if `p < text.len()`, the provenance start of the output scalar that begins at `p`;
  - if `p == text.len() > 0`, the provenance end of the last output scalar;
  - if `text` is empty, `0`.
- The map is monotonic non-decreasing, and every returned value is a char boundary of the input.

## C3. Tamil letters

`letters(normalized: &str) -> (Vec<Unit>, Vec<Diagnostic>)`. The input is already normalized, and diagnostic offsets are bytes into it.

**Inventory**, exactly the scalars in the C5 tables:

- 12 independent vowels, plus `ஃ`;
- 22 consonants: the 18 Tamil consonants and ஜ ஷ ஸ ஹ;
- 11 vowel signs, plus pulli U+0BCD.

Matching, in priority order at each position:

1. **`ஸ்ரீ`**: exactly ஸ U+0BCD ர U+0BC0, as 4 scalars. It is one letter. A mark that follows it is a stray mark.
2. **`க்ஷ`**: க U+0BCD ஷ, plus at most one vowel sign or pulli. It is one letter.
3. A consonant plus at most one vowel sign or pulli, as one letter.
4. An independent vowel or `ஃ`, as one letter.
5. Any vowel sign, pulli or U+0BD7 left unconsumed by rules 1–4 is its own `Other` unit, and gives `Diagnostic::StrayMark { byte_offset }`. Example: U+0BD7 does not block the C2 fold, so `கெளௗ` normalizes to `கௌௗ`, which is one letter `கௌ` and a stray mark at byte 6.
6. Any other scalar is its own `Other` unit, with its script taken from C4.

**Conjunct expansion.** For C5 and C6, `க்ஷ` encodes as க்+ஷ(+sign), and `ஸ்ரீ` encodes as ஸ்+ரீ, except for the C6 `sri` rule. C3 still reports each conjunct as one unit.

`tamil_letters_only(s)` is the concatenation of the text of every `Letter` unit of `normalize(s)`, with no separators.

Golden values:

| Input | Letters |
|---|---|
| `தமிழ்` | `["த", "மி", "ழ்"]` |
| `க்ஷேத்ரம்` | `["க்ஷே", "த்", "ர", "ம்"]` |
| `ஸ்ரீமுருகா` | `["ஸ்ரீ", "மு", "ரு", "கா"]` |
| `அஃது` | `["அ", "ஃ", "து"]` |

Implementation: a hand-written state machine. Do not use UAX #29 grapheme clustering.

## C4. Scripts, tokens and spans

```rust
pub enum Script { Tamil, Latin, Digit, TamilDigit, Punct, Space, Other }  // JSON: "tamil", "latin", "digit", "tamil_digit", "punct", "space", "other"
pub struct Token { pub text: String, pub script: Script, pub start: usize, pub end: usize } // text normalized (Latin NOT lowercased here); start/end = bytes into the ORIGINAL input
// native JSON: {"text": "...", "script": "tamil", "span": {"start": 0, "end": 21, "unit": "byte"}}
```

Classification of each scalar:

| Class | Scalars |
|---|---|
| Tamil | Tamil letters (C3) and stray Tamil marks |
| TamilDigit | U+0BE6–U+0BF2 |
| Latin | ASCII letters, U+00C0–U+024F except U+00D7 and U+00F7 |
| Digit | General category `Nd`, except Tamil digits |
| Space | Unicode `White_Space` |
| Punct | General category `P*` or `S*`, plus U+0BF3–U+0BFA |
| Other | Everything else, including U+0BD0 ௐ |

A token is a maximal run of a single script among Tamil, Latin, Digit, TamilDigit and Other. Space and Punct only separate tokens. A token's `start`/`end` are `to_original_range` (C2) of its normalized byte range, so the spans of neighbouring tokens may overlap when they share provenance.

**Span units:**

| Boundary | Unit | Base |
|---|---|---|
| Rust | bytes | 0, half-open |
| SQL (pgrx) | scalars | 1, start inclusive, end exclusive |
| WASM and boundary JSON | UTF-16 code units | 0, half-open |

Every JSON span is `{ "start": n, "end": n, "unit": u }` and always carries `unit`. Native JSON uses `"byte"`, and boundary JSON uses `"utf16"` (General conventions). Input accepted by WASM is defined in C12.

The span helpers are:

- `span::bytes_to_utf16(text, byte) -> usize`;
- `span::bytes_to_scalar1(text, byte) -> usize`;
- `span::utf16_to_bytes(text, unit) -> Option<usize>`. It returns `None` when `unit` is past the end of `text` in UTF-16 units, or falls between the two halves of a surrogate pair.

For `bytes_to_*`, a non-boundary byte is a programming error, and the function returns the conversion for the previous boundary. Adapters never pass one: they check byte input first (C12).

Golden: in `முத்தைத்தரு பத்தித் திருநகை`, the text `முத்தைத்தரு பத்தித்` is bytes `[0, 55)` and UTF-16 `[0, 19)`, and `முத்தைத்தரு` is bytes `[0, 33)` and UTF-16 `[0, 11)`. In the other direction, `utf16_to_bytes(line, 19) = Some(55)`. For `"\u{11FC0}த"`, `utf16_to_bytes(s, 2) = Some(4)` and `utf16_to_bytes(s, 1) = None`.

## C5. `compact_ascii`, version 1

An injective ASCII encoding of the Tamil letters of a C2-normalized string. Every non-letter unit is dropped. Conjuncts are expanded (C3).

| Consonant | Code | Consonant | Code | Consonant | Code |
|---|---|---|---|---|---|
| க | `k` | ந | `n` | ழ | `z` |
| ங | `G` | ப | `p` | ள | `L` |
| ச | `c` | ம | `m` | ற | `R` |
| ஞ | `J` | ய | `y` | ன | `Q` |
| ட | `T` | ர | `r` | ஜ | `j` |
| ண | `N` | ல | `l` | ஷ | `S` |
| த | `t` | வ | `v` | ஸ | `s` |
| | | | | ஹ | `h` |

| Vowel (independent / sign) | Code | Vowel (independent / sign) | Code |
|---|---|---|---|
| அ / inherent | `a` | எ / ெ | `e` |
| ஆ / ா | `A` | ஏ / ே | `E` |
| இ / ி | `i` | ஐ / ை | `Y` |
| ஈ / ீ | `I` | ஒ / ொ | `o` |
| உ / ு | `u` | ஓ / ோ | `O` |
| ஊ / ூ | `U` | ஔ / ௌ | `W` |

How a letter is encoded:

| Letter form | Encoding |
|---|---|
| Consonant + pulli | The consonant code alone |
| Consonant with the inherent vowel | The consonant code + `a` |
| Consonant + vowel sign | The consonant code + the vowel code |
| Independent vowel | `x` + the vowel code |
| `ஃ` | `q` |

Every output character is an ASCII letter. `pg_trgm` folds case when it extracts trigrams, so the index returns a superset. The case-sensitive `LIKE` recheck keeps the result exact.

| Tamil | `compact_ascii` |
|---|---|
| `முத்தைத்தரு பத்தித் திருநகை` | `muttYttarupattittirunakY` |
| `அத்திக்கிறை` | `xattikkiRY` |
| `பள்ளி` / `பல்லி` | `paLLi` / `palli` |
| `தமிழ்` | `tamiz` |
| `என்று` | `xeQRu` |
| `திருனகை` | `tiruQakY` |
| `ஸ்ரீமுருகா` | `srImurukA` |
| `முருகன் temple 12` | `murukaQ` |

Property: `decode(compact_ascii(s)) == tamil_letters_only(s)`. The decoder is test-only.

`compact_ascii_indexed(normalized) -> (String, Vec<CodeUnit>)`, where `CodeUnit { code: Range<usize>, unit_index: usize }` records, for each emitted letter, its code range and the index of its C3 unit.

## C6. `roman_key`, version 1

Rules:

- Process **every** maximal C4 Tamil and Latin token independently. C8's searchability filter does not apply here. Emit the transliteration of each Tamil token and the lowercased text of each Latin token, joined by one ASCII space. Discard all other scripts. A token whose output is empty, such as a Tamil token made only of stray marks, is omitted and adds no space. For example, `roman_key("é test") == "é test"` (its skeleton is `test`).
- Within a Tamil token, expand conjuncts into component units for context matching.
- Consume an initial `ஸ்ரீ` as `sri`, and restart the context after it. Initial means it begins at the first scalar of the Tamil token; a stray mark before it makes it non-initial.
- For each consonant, evaluate the context rows below from top to bottom. The first matching row wins. If no row matches, use the base value.
- "Preceded by a vowel" means the previous unit is an independent vowel, a consonant with the inherent vowel, or a consonant with a vowel sign.
- A "geminate" is the same consonant written as pulli + consonant.
- Context never crosses a token boundary. It examines the immediately adjacent expanded units, `Other` units (stray marks) included, so a stray mark between two letters blocks the rows that need a letter there.

Base values:

| Letter | Roman | Letter | Roman | Letter | Roman |
|---|---|---|---|---|---|
| க | `k` | ந | `n` | ழ | `zh` |
| ங | `ng` | ப | `p` | ள | `l` |
| ச | `s` | ம | `m` | ற | `r` |
| ஞ | `nj` | ய | `y` | ன | `n` |
| ட | `d` | ர | `r` | ஜ | `j` |
| ண | `n` | ல | `l` | ஷ | `sh` |
| த | `th` | வ | `v` | ஸ | `s` |
| | | | | ஹ | `h` |

| Vowel (independent / sign) | Roman | Vowel (independent / sign) | Roman |
|---|---|---|---|
| அ / inherent | `a` | எ / ெ | `e` |
| ஆ / ா | `aa` | ஏ / ே | `e` |
| இ / ி | `i` | ஐ / ை | `ai` |
| ஈ / ீ | `ee` | ஒ / ொ | `o` |
| உ / ு | `u` | ஓ / ோ | `o` |
| ஊ / ூ | `oo` | ஔ / ௌ | `au` |

`ஃ` is `h`.

Context rows, evaluated top to bottom; the first match wins:

| # | Consonant | Context | Roman |
|---|---|---|---|
| 1 | க | either half of a geminate | `k` |
| 2 | க | after ங் | `g` |
| 3 | க | preceded by a vowel and not carrying pulli | `g` |
| 4 | ச | either half of a geminate | `ch` |
| 5 | ச | after ஞ் | `j` |
| 6 | ட | either half of a geminate | `t` |
| 7 | ட | otherwise | `d` |
| 8 | த | after ந் | `dh` |
| 9 | ப | after ம் | `b` |
| 10 | ற | first half of a geminate | `t` |
| 11 | ற | second half of a geminate | `r` |
| 12 | ற | after ன் | `dr` |
| 13 | ங் | before க | `n` |
| 14 | ஞ் | before ச | `n` |

| Tamil | `roman_key` |
|---|---|
| `முத்தைத்தரு பத்தித் திருநகை` | `muththaiththaru paththith thirunagai` |
| `அத்திக்கிறை` | `aththikkirai` |
| `பள்ளி` / `பல்லி` | `palli` / `palli` |
| `தமிழ்` | `thamizh` |
| `என்று` | `endru` |
| `வெற்றி` | `vetri` |
| `மஞ்சள்` | `manjal` |
| `வந்த` | `vandha` |
| `அம்பு` | `ambu` |
| `சங்கம்` | `sangam` |
| `பச்சை` | `pachchai` |
| `பட்டம்` | `pattam` |
| `முருகன்` | `murugan` |
| `பெருமாளே` | `perumaale` |
| `ஸ்ரீமுருகா` | `srimurugaa` |
| `முருகன் temple 12` | `murugan temple` |

`roman_key` is used for display, for explanations and as the source of `roman_skeleton`. C10 also uses it to verify word boundaries and refold a pair of adjacent lines (CR-11).

`roman_key_indexed(normalized) -> (String, Vec<Option<usize>>)` returns, for each output byte, the index of the C3 unit it came from.

- A Latin character's unit is its own `Other` unit.
- A multi-character output such as `th` or `sri` gives every one of its bytes the same unit. For `sri`, that is the `ஸ்ரீ` unit.
- A space that joins two tokens is `None`.

## C7. `roman_skeleton`, version 1

Apply these steps exactly once, in order. Never re-skeletonize a skeleton.

**Pass semantics.** In steps 2, 3 and 4, **each listed rule `a→b` is its own pass**: one left-to-right, non-overlapping scan of the whole string. The rules run in the listed order, and each rule sees the output of the rules before it. A step is therefore not one combined pass. For example, in step 4 `aa→a` runs over the whole string before `ae→e` starts, so `aae → ae → e`. This matches `keys_oracle.py`, which applies `str.replace` once per rule.

1. Lowercase. Delete every character outside `a`–`z`, including spaces.
2. Digraphs, in this order: `zh→l`, `sh→s`, `ch→s`, `th→t`, `dh→t`, `kh→k`, `gh→k`, `ph→p`, `bh→p`.
3. Single letters: `d→t`, `g→k`, `b→p`, `f→p`, `j→s`, `c→s`, `z→l`, `q→k`, `w→v`, `x→ks`. Then delete every `h`.
4. Vowels, in this order: `aa→a`, `ee→i`, `ii→i`, `oo→u`, `uu→u`, `ae→e`, `ei→ai`.
5. Collapse every run of one repeated letter to a single letter.
6. Replace `ntr` with `nr`.

The function is **not idempotent**: `roman_skeleton("aaae") == "ae"`, and that value would skeletonize to `e`.

`roman_skeleton_indexed(roman, prov: &[Option<usize>]) -> (String, Vec<Range<usize>>)` gives each output character a range of C3 unit indices: the minimum through the maximum, plus one, of the units of the input characters it came from.

- `prov` has one entry per byte of `roman`, as `roman_key_indexed` returns it. A character's units are those on its bytes. Bytes past the end of `prov` count as `None`.
- A digraph output (`th → t`) takes the union of both input characters.
- Each character of a multi-character output (`x → ks`) takes the units of its single input.
- When a rule matches several characters and emits several (`ei → ai`, `ntr → nr`), **every** emitted character takes the union of all the matched characters (CR-8). This is the same rule as C2 step 4.
- A collapsed run takes the union of the whole run.
- Deleted characters, including `h`, spaces and characters whose unit is `None`, contribute nothing to any range. A `None` unit never changes the output string: `roman_skeleton_indexed(roman, prov).0 == roman_skeleton(roman)` for every `prov`.
- For `prov` from `roman_key_indexed`, every output character has at least one source unit with `Some` index (only joining spaces are `None`). For any other `prov`, an output character with no `Some` source gets the empty range `e..e`, where `e` is the end of the previous character's range, or 0 for the first. Callers ignore empty ranges when taking a union (C10).

| Input | `roman_skeleton` |
|---|---|
| `muthai tharu pathi` | `mutaitarupati` |
| `muththai tharu paththi` | `mutaitarupati` |
| `muththaiththaru paththith thirunagai` | `mutaitarupatitirunakai` |
| `aththikkirai` | `atikirai` |
| `palli` | `pali` |
| `thamizh` | `tamil` |
| `pazhani` / `palani` | `palani` |
| `endru` | `enru` |
| `thaayaar` | `tayar` (`ay` is never folded) |
| `aaae` | `ae` |
| `aae` | `e` (`aa→a`, then `ae→e`) |
| `aee` | `ai` (`ee→i`, then nothing) |
| `paei` | `pai` (`ae→e` gives `pei`, then `ei→ai`) |

Measured on PostgreSQL 14: `'mutaitarupati' <<-> 'mutaitarupatitirunakai'` returns 0.0714 (714 basis points). The space-preserving form gave 0.333.

## C8. Query plan

`plan_query(query: &str, v: RulesVersion, stats: &TermStats) -> Result<QueryPlan, AnalysisError>`

```rust
pub struct QueryPlan {
    pub rules_version: u32,
    pub original: String,                 // the input, untouched
    pub normalized: String,               // C2
    pub scripts: Vec<Script>,             // distinct scripts of ALL C4 tokens, in order of first occurrence
    pub tokens: Vec<Token>,               // searchable tokens (see below), in order; Latin text lowercased
    pub tamil_only: bool,                 // every searchable token is Tamil
    pub literal: Option<String>,          // = normalized when tamil_only, else None
    pub compact_patterns: Vec<Variant>,   // not LIKE-escaped, never empty strings
    pub skeleton_variants: Vec<Variant>,  // never empty strings; array index = Branch C variant_index
    pub fragments: Vec<Fragment>,         // one per searchable token, same order as `tokens`
    pub stats_song_count: u32,            // N of the TermStats used (0 for TermStats::empty())
    pub fuzzy_enabled: bool,
    pub accept_threshold: u16,
}
pub struct Variant { pub text: String, pub cost: u16, pub kind: VariantKind, pub tokens: Vec<VariantToken> }
pub enum VariantKind { Literal, Gemination, Elision, Spelling }          // kind_order = declaration order
pub struct VariantToken {
    pub text: String,                    // the token as changed by this variant (Tamil normalized, Latin lowercased)
    pub compact: Option<String>,         // compact_ascii(text) for Tamil tokens, None for Latin
    pub skeleton: String,                // roman_skeleton(roman_key(text)) for Tamil, roman_skeleton(text) for Latin
    pub source_tokens: Range<usize>,     // indices into QueryPlan.tokens; length 2 after an elision merge, else 1
}
pub struct Fragment { pub token_index: usize, pub compact: Option<String>, pub skeleton: String,
                      pub idf_bp: u16, pub ubiquitous: bool }
```

**Searchable tokens.**

- A C4 token is searchable when it is either:
  - a Tamil token that contains at least one `Letter` unit (C3); or
  - a Latin token whose `roman_skeleton` of its lowercased text is non-empty.
- Every other token is not searchable: Digit, TamilDigit, Other, a Tamil token made only of stray marks, and a Latin token such as `é` whose skeleton is empty.
- Latin token text is lowercased with Unicode `to_lowercase` before any rule in this section.
- If there is no searchable token, the result is `EmptyQuery`.

**Adjacency.** Two consecutive searchable tokens are *adjacent* when only U+0020 characters, or nothing, lie between them in the normalized text. A digit, a punctuation mark, an Other token or an unsearchable token between them breaks adjacency.

**Whole-query variants.** Each variant is a list of variant tokens.

- **Literal**, cost 0. One variant token per searchable token.
- **Gemination**, cost 300. Applies to adjacent Tamil tokens where the second begins with a consonant letter of க, ச, த or ப (with any vowel or pulli). Each such pair gives one variant:
  - if the first token ends with that consonant + pulli, remove it;
  - otherwise, append that consonant + pulli to the first token.

  The token mapping stays one to one. The test looks at the first scalar of the second token, so a token that begins with the conjunct `க்ஷ` counts as beginning with `க` (`அ க்ஷே` gives `அக் க்ஷே`, as `keys_oracle.py` does).
- **Elision**, cost 400.
  - **Tamil.** For adjacent Tamil tokens, when the first ends with a hard consonant (க ச ட த ப ற) + `ு` and the second begins with an independent vowel V:
    1. replace `ு` with V's sign (nothing for `அ`, which leaves the inherent vowel);
    2. drop V;
    3. join the two tokens into one variant token whose `source_tokens` covers both.
  - **Latin.** For adjacent Latin tokens, when the first is at least 2 characters long, ends with `u`, and has an ASCII consonant (`[b-df-hj-np-tv-z]`) before that `u`, and the second begins with `a`, `e`, `i`, `o` or `u`: drop the final `u`. The tokens are not joined, and the mapping stays one to one.
- **Sandhi rules in general.** Each sandhi variant changes exactly one boundary. Sandhi rules apply only between adjacent tokens of the same script. Boundaries are processed in index order, and for each boundary gemination comes before elision.
- **Spelling**, Latin tokens only. The bidirectional pairs come from the bundle (C13). Per token:
  - `am$` gives `um$`, or `um$` gives `am$`, at cost 200.
  - `ai$` gives `e$`, or else `e$` gives `ai$`, at cost 300.
  - Scan left to right for `o` and `oa`, at cost 400. At each position, if `oa` starts there it yields `o` and the scan skips 2; otherwise an `o` yields `oa` and the scan skips 1.
  - For each ASCII Latin token with at least five letters, also consider the first `rr → tr`. With exactly one Latin token, also consider its first `ny → nj` and initial `ye → e` under the same length restriction. Each alternative costs 300. These are query-only conventions.
  - Each alternative replaces exactly one occurrence. Sort the alternatives by `(cost, new_token, occurrence_index)`. Drop any equal to the original or already kept. Keep at most 3.
- **Spelling enumeration**, best first. This matches `spelling_variants` in the oracle exactly.
  - Token i has choices `0..=k_i`. Choice 0 is the unchanged token, and choices `1..=k_i` are its alternatives in the order above. Tamil tokens have `k_i = 0`. If every `k_i` is 0, there are no spelling variants.
  - A state is a choice vector. Its priority is `(total_cost, encoded_skeleton, choice_vector)`, compared lexicographically, where `encoded_skeleton` is the whole-variant skeleton.
  - Push the all-zero vector and mark it seen. Then, while the heap is non-empty and fewer than 64 states have been popped:
    1. Pop the minimum state. This counts as one pop, including the all-zero state.
    2. Unless it is the all-zero vector, emit it as a Spelling variant.
    3. For each i in index order with `c_i < k_i`, push the vector with `c_i + 1`, if it has not been seen, and mark it seen.
  - Sandhi and spelling are never combined in one variant.

**Encoding into the two lists.**

1. For each whole-query variant, compute two encodings:
   - **compact**: the concatenation of `compact_ascii` over its Tamil variant tokens;
   - **skeleton**: `roman_skeleton` of the variant's tokens romanized (C6) and joined with one space.
2. Drop empty encodings.
3. Sort each list by `(cost, encoded_text, kind_order, generation_order)`. Generation order is: the literal, then sandhi variants in the order generated above, then spelling variants in pop order.
4. Remove duplicates by encoded text, keeping the first.
5. Keep the first 8.
6. Fill each kept variant's `tokens`:
   - in `compact_patterns`, only its Tamil variant tokens;
   - in `skeleton_variants`, all of its variant tokens.

**Mixed queries.** The compact projection of a mixed query covers only its Tamil tokens. It may retrieve candidates, but it can never set the Compact, SandhiRule or (compact-matched) Alias tier. Only `tamil_only` plans reach those tiers.

**`Fragment`.**

- `compact` is `Some(compact_ascii(token))` for Tamil tokens and `None` for Latin tokens.
- `skeleton` is the token's skeleton.
- `idf_bp` is `stats.idf_bp(skeleton)` (C10).
- `ubiquitous` is `stats.df_ratio_ubiquitous(skeleton)`.

LIKE escaping (`\`, `%` and `_` become `\\`, `\%` and `\_`) and `%` wrapping are done by the candidate executor (C15), never inside the plan.

Golden values, produced with `keys_oracle.py --plan` (add `--plan-tokens` to see the `tokens` arrays):

| Query | `compact_patterns` | `skeleton_variants` |
|---|---|---|
| `முத்தை தரு` | `muttYtaru`/0/literal, `muttYttaru`/300/gemination | `mutaitaru`/0/literal. The gemination duplicate is removed |
| `அத்திக்கு இறை` | `xattikkuxiRY`/0/literal, `xattikkiRY`/400/elision | `atikuirai`/0/literal, `atikirai`/400/elision. The elision variant has one token, `atikirai`, with `source_tokens` 0..2 |
| `அத்திக்கு, இறை` (not adjacent) | `xattikkuxiRY`/0/literal | `atikuirai`/0/literal |
| `aththikku irai` | `[]` | `atikuirai`/0/literal, `atikuire`/300/spelling, `atikirai`/400/elision |
| `muthai tharu pathi` | `[]` | `mutaitarupati`/0/literal (tokens `mutai`, `taru`, `pati`), `mutetarupati`/300/spelling (tokens `mute`, `taru`, `pati`) |
| `muthai தரு` (mixed) | `taru`/0/literal | `mutaitaru`/0/literal, `mutetaru`/300/spelling |
| `முத்தை tharu` (mixed, no cross-script sandhi) | `muttY`/0/literal | `mutaitaru`/0/literal |
| `காட்டு அரசு` | `kATTuxaracu`/0/literal, `kATTaracu`/400/elision | `katuarasu`/0/literal, `katarasu`/400/elision |
| `éu irai` (no Latin elision after `é`) | `[]` | `uirai`/0/literal, `uire`/300/spelling |

`kandam pazham oattam thaye murugane` reaches the cap. Its `compact_patterns` is `[]`, and its `skeleton_variants` are, in order:

1. `kantampalamoatamtayemurukane`/0/literal
2. `kantampalamoatumtayemurukane`/200
3. `kantampalumoatamtayemurukane`/200
4. `kantumpalamoatamtayemurukane`/200
5. `kantampalamoatamtayaimurukane`/300
6. `kantampalamoatamtayemurukanai`/300
7. `kantampalamotamtayemurukane`/400
8. `kantampalumoatumtayemurukane`/400

Entries 2–8 are all of kind spelling.

## C9. Document keys

```rust
pub struct LineKeys { pub normalized: String, pub compact_ascii: String, pub roman_key: String, pub roman_skeleton: String }
pub fn line_keys(line: &str, v: RulesVersion) -> Result<LineKeys, AnalysisError>;            // InputTooLarge over 4096 bytes
pub fn song_terms(lines: &[&str], v: RulesVersion) -> Result<Vec<String>, AnalysisError>;
```

`song_terms` returns the normalized Tamil tokens of all lines, excluding tokens over 512 bytes. They are deduplicated and sorted by scalar order. The caller passes lyric lines only, and the call fails with `InputTooLarge` when the lines total more than 65,536 bytes.

## C10. Ranking

```rust
pub struct TermStats { /* private */ }
impl TermStats {
    pub fn empty() -> Self;                                       // N = 0
    pub fn new(song_count: u32, terms: Vec<(String, u32)>) -> Result<Self, AnalysisError>;
    pub fn song_count(&self) -> u32;
    pub fn idf_bp(&self, token_skeleton: &str) -> u16;
    pub fn df_ratio_ubiquitous(&self, token_skeleton: &str) -> bool; // df >= 5 && 5*df > N
}
pub struct ByteSpan { pub start: usize, pub end: usize }        // native JSON {"start","end","unit":"byte"}
pub enum Branch { A, B, C, D, E }                               // JSON "a".."e"
pub enum AliasMatch { Compact, Skeleton }                       // which alias key matched (Compact wins if both)
pub struct AliasHit { pub alias_id: i64, pub span: ByteSpan, pub matched_by: AliasMatch }
pub struct Candidate {
    pub line_id: i64, pub song_id: i64, pub song_number: String, pub line_no: i32, pub source_revision: i32,
    pub original_text: String, pub keys: LineKeys, pub branch: Branch,
    pub skeleton_distance_bp: Option<u16>,   // Branch C only
    pub variant_index: Option<usize>,        // Branch C only: index into plan.skeleton_variants
    pub alias: Option<AliasHit>,             // Branch E only
}
pub enum Tier { ExactOriginal, ExactNormalized, Compact, SandhiRule, Alias, Approximate }   // tier order = declaration order
pub enum Evidence { LiteralSubstring, CompactSubstring, GeminationVariant, ElisionVariant, ApprovedAlias,
                    OrderedTerms, RomanSkeleton, TokenCoverage, RareTerm }               // emitted in declaration order
pub enum MatchKind { Literal, Compact, Sandhi, Alias, Transliteration, CrossLine }
pub struct Verified { pub tier: Tier, pub spans: Vec<ByteSpan>, pub evidence: Vec<Evidence> }
pub struct RankedLine { pub line_id: i64, pub song_id: i64, pub song_number: String, pub line_no: i32,
                        pub source_revision: i32, pub tier: Tier, pub match_kind: MatchKind, pub score: u16,
                        pub spans: Vec<ByteSpan>, pub evidence: Vec<Evidence> }          // spans: bytes into original_text
pub struct RankedSong { pub song_id: i64, pub song_number: String, pub score: u16, pub match_kind: MatchKind,
                        pub supporting_line_ids: Vec<i64>, pub supporting_line_nos: Vec<i32> }
pub enum RankStatus { Ok, NoConfidentMatch }
pub struct Ranking { pub status: RankStatus, pub results: Vec<RankedLine>, pub songs: Vec<RankedSong>,
                     pub suggestions: Vec<RankedLine> }

pub fn verify(plan: &QueryPlan, original_line: &str) -> Option<Verified>;
pub fn rank(plan: &QueryPlan, candidates: &[Candidate]) -> Ranking;   // all statistics travel inside the plan
```

**`TermStats`.**

- The WASM adapter may prepare an immutable snapshot with `prepareTermStats(stats)` (C12 result envelope). Reuse is by snapshot identity only. The full snapshot loader shares a pending read per edition and rules version for up to 60 seconds. Live search instead plans once with empty statistics, starts candidate retrieval, and concurrently selects N and original terms for the literal fragment skeletons in a single indexed snapshot. Replan with these terms before ranking. This preserves maximum df across collisions. A rebuild invalidates that edition. Mutable inputs to `planQuery` remain uncached.
- `new` normalizes each term (C2) and computes its skeleton as `roman_skeleton(roman_key(term))`. It returns `StatsInvalid` when any df is 0 or exceeds N.
- `idf_bp(skel) = 10000 * (N - df) / N`, where df is the **largest** df among terms whose skeleton equals `skel`.
- When no term matches, or N < 5, `idf_bp` is 10000. Fewer than 5 songs say nothing about how common a term is (CR-17).
- Native JSON: `{"song_count": 5, "terms": [["பெருமாளே", 5], ...]}`.

**Letter alignment.** An occurrence `[a, b)` in a text is letter-aligned when all three hold:

- the scalar at `a` is not a vowel sign, pulli or U+0BD7;
- the scalar at `b`, if any, is not one either;
- the occurrence does not start or end strictly inside a `ஸ்ரீ` or `க்ஷ` letter (C3).

In `compact_ascii`, an occurrence is letter-aligned when it starts and ends on `CodeUnit` boundaries. The **leftmost** occurrence is the leftmost of the letter-aligned occurrences. Occurrences that are not aligned are skipped, not fatal.

**Verification (`verify`).** This produces the verified tiers. It returns `None` unless `plan.tamil_only`. It checks, in order, and the first hit wins:

| # | Tier | Hit condition | Span | Evidence |
|---|---|---|---|---|
| 1 | ExactOriginal | `plan.literal` occurs letter-aligned in `original_line` | that occurrence | `LiteralSubstring` |
| 2 | ExactNormalized | `plan.literal` occurs letter-aligned in the normalized line | `to_original_range` of it | `LiteralSubstring` |
| 3 | Compact | `compact_patterns[i]` with kind Literal occurs aligned in the line's `compact_ascii` | code units → C3 units → normalized bytes → `to_original_range` | `CompactSubstring` |
| 4 | SandhiRule | a Gemination or Elision compact pattern occurs aligned. Try them in list order, and the first that hits wins | as in row 3 | `GeminationVariant` or `ElisionVariant`, by the winning pattern's kind |

Verified tiers always have `cov = 10000`, and every fragment counts as matched.

**Approximate matching.** This applies to Branch C candidates with `skeleton_distance_bp` and `variant_index` both present and `variant_index < plan.skeleton_variants.len()`. Other candidates are not scored as approximate.

- **Tokens.** Let V be `plan.skeleton_variants[variant_index]`. Its tokens with a non-empty `skeleton` are the *match tokens*, in order, and n is their count.
- **Weights.** For each match token, `w = max(fragments[j].idf_bp for j in source_tokens)`. A match token is ubiquitous when every fragment in its `source_tokens` is ubiquitous.
- **Finding matches.** Look for each match token's skeleton in the line's `roman_skeleton`, which contains no spaces, as an approximate substring.
  - At most `floor(len/4)` edits are allowed, measured by unit-cost Levenshtein (Sellers' algorithm, no transposition).
  - Among non-empty matches that do not overlap an interval already used, choose the minimum `(edit_distance, start, end)`.
  - Search the suffix from the cursor first, then the whole line. On success, move the cursor to the end of the match. On failure, leave the cursor where it is.
- **Bounded recovery after ordinary matching.** In a two-token variant allow one unused adjacent swap in a Latin skeleton of length 4–32 only alongside exact evidence for the other token. If ordered coverage fails or neither match is exact, also check the first two source words independently before folding them together. For two Latin skeletons of lengths at least 4 and 3, require one exact word and one exact or repaired word. A repair on 4–24 ASCII letters allows one adjacent swap before or after folding or a dropped letter, including a consonant between identical collapsed vowels.
  - For an incomplete ordinary match with positive distance, check a literal raw Latin swap against the start of the source. Require at least seven folded characters, the complete first word (at least three characters) and at least two characters beyond it. For two tokens require the entire second skeleton of length ≥3. Check incomplete final folds only on long joined keys (≥10) against actual source prefixes. A mixed prefix requires an initial Tamil word of ≥4 query scalars with at most its final vowel sign or pulli omitted, followed by a Latin skeleton of length ≥4 matching the next Roman word prefix after dropping an optional trailing a.
  - Score a verified recovery independently at `6899 - recovery_variant.cost / 3`. Retain complete ordered exact matches and keep the ordinary result on a tie. Apply the existing weight and ubiquity caps.
  - For two tokens of at least three skeleton characters each with incomplete coverage, a joined skeleton of length at least eight and distance at most 3500 (2000 for Tamil-only input) may use the ordinary substring matcher once on the combined key. Split the interval proportionally to the token skeleton lengths, rounding to nearest with at least three characters on each side. Each side must contain a trigram from its corresponding token and the interval must be longer than either token. Verified pairs count as full, ordered coverage. Highlight the verified interval.
  - For an incompletely ordered Latin variant with at least three tokens, at least 12 folded characters and distance ≤3500, also check the entire line word by word. Require equal word counts and compare each query token to the independently folded Roman source word at that position. Require two exact words of length ≥3. Total Levenshtein edits must be ≤3, with each edited pair retaining at least two characters and half the longer word (longer length minus edits). Use the full line interval and ordinary full coverage and order with the scored variant's cost, similarity and existing caps.
  - **Word boundaries (CR-14).** In the two-word Latin repair, recognize initial `ny` against source `nj`. A source word of at most 24 ASCII characters may drop one letter before folding to a query skeleton of at least five characters. The other word must match independently. For a joined repaired prefix of length ≥9 with a shared boundary consonant, one additional character beyond the first word is sufficient only if the second source skeleton starts with the last two characters. Score this weaker recovery at 6399.
  - In a mixed prefix, a final e can complete to ee only against the second source word ending in ee with the matching fold. A three-character second skeleton requires at least six Tamil scalars in the first query word and six raw Latin characters in the second. For two literal Tamil words at distance ≤3500, one consonant may change in the first word when both source words have length ≥4 C3 units, all signs are unchanged and the second word matches exactly.
  - For the full Latin line, interpret initial ny against source nj. A final nj may share its folded s with the following word when both next words start with folded s and the source explicitly starts with s. Count only anchors with at least three matched query characters. Preserve original segmentation before trying to rejoin two Roman pieces separated by a Tamil-block C4 Other scalar inside a source word. If a nonliteral KNN variant fails, a separately verified literal line can score 6000 independent of the KNN score. Keep the higher score and apply the usual caps.
- **Coverage.** `cov = Σ w(matched) * 10000 / Σ w(all)`. When `Σ w(all)` is 0, `cov` is 0.
- **Order.** `ord = pairs_in_order * 10000 / (n - 1)`, where `pairs_in_order` counts consecutive match tokens that both matched with the first ending at or before the second starts. When `n = 1`, `ord = 10000`.
- **Similarity.** `sim = 10000.saturating_sub(skeleton_distance_bp)`. Out-of-range input therefore cannot panic.
- **Cost.** `cost = min(10000, V.cost * 10)`.
- **Score.** `raw = (4500*cov + 2000*ord + 2500*sim + 1000*(10000 - cost)) / 10000`, then `score = raw * 6999 / 10000`. The intermediates are `u64`.
- **Opening prefix.** For non-Tamil-only input of at least seven trimmed scalars and at most two match tokens, boost a first-line skeleton starting with the entire variant by `450 - min(V.cost, 300)/3`, capped at 6999. Require the unboosted acceptance threshold and either a literal or a single match token. For keys of length ≤5 with no literal Roman prefix, limit the boost to 6899 without lowering the base score. A literal single-token opening prefix of folded length ≥6 ending in r may match tr at that position when the first Tamil word contains ற்ற. Use a 6799 ceiling for this incomplete rr spelling, still requiring ordinary acceptance.
- **Weak evidence.** Cap at threshold minus one for a multi-token match without an exact token above distance 5500. For Tamil-only queries with positive distance instead require a compact fragment of length ≥3 present in the line, an entire skeleton match, or an exact token and a token at the beginning of the skeleton. A non-compact-confirmed edited Tamil skeleton of length ≤4 in a multi-token match also triggers the cap above distance 3000. For multi-token Tamil with a non-exact token above distance 4500, require a query skeleton token at the start of the line. All existing ubiquitous and weight caps still apply.
- At least one match token must match. Otherwise the candidate has no approximate entry.

Approximate evidence is these, in declaration order:

- `OrderedTerms`, if `n >= 2` and `ord = 10000`;
- `RomanSkeleton`, always;
- `TokenCoverage`, always;
- `RareTerm`, if `plan.stats_song_count >= 5` and some matched token has `w >= 9000`.

**Approximate display spans.**

1. Map each matched skeleton interval to C3 unit indices with `roman_skeleton_indexed` over `roman_key_indexed` of the normalized line, taking the union of its characters' ranges.
2. Map those units to the C4 tokens that contain them, using `tokenize_normalized`.
3. Each such token contributes its original span `[start, end)`.
4. Sort the spans. Merge any that are identical, overlap, or are separated only by whitespace in the original.

Golden: `muthai tharu pathi` against the opening line.

- `mutai`, `taru` and `pati` match at skeleton `[0,5)`, `[5,9)` and `[9,13)`, so `cov = 10000` and `ord = 10000`.
- The spans expand to the tokens `முத்தைத்தரு` and `பத்தித்`. These merge into bytes `[0, 55)`, which is UTF-16 `[0, 19)`.
- With `skeleton_distance_bp = 714` and cost 0: `raw = 98215000 / 10000 = 9821`, so `score = 9821 * 6999 / 10000 = 6873`.
- Evidence with `TermStats::empty()`: `[OrderedTerms, RomanSkeleton, TokenCoverage]`.

**Alias tier.** A Branch E candidate earns the Alias tier when every one of these holds:

- `span.start < span.end <= original_text.len()`, and both offsets are char boundaries;
- either `matched_by = Skeleton`, or `matched_by = Compact` and `plan.tamil_only`.

Its spans are `[span]`, its evidence is `[ApprovedAlias]`, and `cov = 10000`.

**Tier scores.**

| Tier | Score |
|---|---|
| ExactOriginal | 9500 + 499 |
| ExactNormalized | 9000 + 499 |
| Compact | 8500 + 499 |
| SandhiRule | 8000 + 499 |
| Alias | 7500 + 499 |
| Approximate | the formula above, at most 6999 |

The 499 is `499 * cov / 10000` with `cov = 10000`.

**Ubiquitous cap.** Cap a line entry's score at `accept_threshold - 1` when either:

- every matched token is ubiquitous (for verified and alias tiers, every fragment); or
- the total weight is 0 (`Σ fragments.idf_bp = 0` for verified and alias tiers, `Σ w(all) = 0` for approximate).

**Line results.**

1. For each candidate, compute every tier it qualifies for, then apply the cap.
2. Keep one entry per `line_id`: the highest score, then tier order, then lower variant cost, then lower variant index, then lower `alias_id` (for two Branch E aliases on one line), then the earlier candidate in input order.
3. Each entry's `match_kind` follows from its tier:

   | Tier | `match_kind` |
   |---|---|
   | ExactOriginal, ExactNormalized | `literal` |
   | Compact | `compact` |
   | SandhiRule | `sandhi` |
   | Alias | `alias` |
   | Approximate | `transliteration` |
4. Sort by `(score desc, tier asc, song_id asc, line_no asc)`.
5. `results` holds the entries with `score >= accept_threshold`.

**Cross-line songs (Branch D).** Group Branch D candidates by song and sort by line number.

- **Boundary verification.** For one fragment, require an exact suffix plus prefix across two consecutive lyrics at the same revision. Require a key of length ≥8, with ≥3 key characters contributed independently by each side. Tamil compact endpoints must align to letters. For Latin, require fuzzy search enabled and recompute C7 over the two C6 keys with source provenance. Return the first verified pair, both supporting lines, and the usual capped score (7000 compact, 6000 skeleton). For two Tamil fragments try an adjacent compact crossing first, using their explicit split for whitespace-separated queries. Otherwise apply the following multi-fragment rules.

- **Verifying a fragment.** A fragment is verified by a line when either:
  - its `compact` occurs letter-aligned in the line's `compact_ascii` (a *compact verification*); or
  - `plan.fuzzy_enabled`, its skeleton has at least 3 characters, and it occurs as an exact substring of the line's `roman_skeleton`.
  - For Tamil-only queries a skeleton fallback must also start a source word and at least one fragment must verify by compact match across the song. Require a whole C4 Tamil token among compact confirmations unless a two-fragment query has compact evidence on consecutive lines.
- **Qualifying.** A song qualifies when every fragment is verified by at least one of its D lines **and** no single line verifies every fragment.
- **Score.** 7000 when every fragment has a compact verification, otherwise 6000. Then apply the ubiquitous cap: cap when every fragment is ubiquitous or `Σ idf_bp` is 0.
- **Approximate crossing (CR-15).** For a Latin query whose song did not reach `accept_threshold` above. The first variant must be the literal one. Every match token in it must have no compact key and an ASCII skeleton, `plan.fuzzy_enabled` must hold and there must be at least four match tokens.
  - Take the song's candidates of **any** branch. If several have the same revision and line number, the first in input order stands for that line. Consider each pair of consecutive line numbers at the same revision with different `line_id`s, the earlier line first.
  - Match the tokens in query order within each line, with the substring matcher and edit limit of *Finding matches* but only from the cursor onwards. The first line starts at its beginning with the first token. The second starts at its end with the last token and goes backwards, on the reversed skeleton and reversed tokens. A failed token leaves the cursor where it is.
  - Consider each split that leaves at least two match tokens on both sides. The tokens before it belong to the first line and the others to the second. Each line is matched once for all splits.
  - Each side needs two matched tokens of at least three skeleton characters. One token of the side must be a *distinctive* match: exact, at least four characters, not ubiquitous and with positive weight. The matched weight of the side must be at least 6000 basis points of that side.
  - `strength = Σ w * 10000 / Σ w(all)`, where an inexact match counts `w * 3 / 4` and an unmatched token counts 0. It must be at least 7000.
  - `score = 5000 + strength * 999 / 10000`, which stays below an exact crossing. The distinctive matches make the ubiquitous cap unnecessary. Keep the best split and pair. On a tie keep the earlier pair, ordered by revision and then line number.
  - **The second line must add something.** Score each of the song's lines on its own by the same two formulas, looking up every token from the start of the line. If any line scores as high as the best pair, the song has no approximate crossing.
  - The supporting lines are the pair.
- **Supporting lines.** For a two-fragment Tamil query prefer the earliest adjacent compact pair in fragment order, even if a fragment also occurs earlier. Otherwise, for each fragment in order, take the verifying line with the lowest `line_no`. When the score is 7000, consider only compact-verifying lines. Remove duplicates, keeping order.

**Songs.**

1. **From line results.** For each song with at least one entry in `results`:
   - `score` is its best line score;
   - `match_kind` is that line's `match_kind`;
   - the supporting lines are its result lines, in result order.
2. **Merging cross-line songs.** For each qualifying cross-line song:
   - if the song is not present yet, add it with `match_kind = cross_line`;
   - if it is present and the cross-line score is strictly higher, take the cross-line score and `match_kind = cross_line`, and append the cross-line supporting lines that are not already listed;
   - otherwise leave the song unchanged.
3. Keep the songs with `score >= accept_threshold`. Sort them by `(score desc, song_id asc)`.

**Status and suggestions.**

- `status = Ok` when `results` or `songs` is non-empty. Then `suggestions = []`.
- Otherwise `status = NoConfidentMatch`, and `suggestions` holds the first 3 entries of the sorted line list, which are all below the threshold.

Example: `முத்தை சரவண` on the sample edition has no line at or above 5000. Song 6 qualifies across lines 1 and 2, by compact verification, at 7000. So `status = Ok`, `results = []`, and `songs = [{song 6, 7000, cross_line, lines [1, 2]}]`.

## C11. Search API

`GET /api/search?q=<query>&edition=<code>` in a Next.js route with `runtime = 'nodejs'`.

- **Edition resolution.** The server env `EDITION_REVISIONS` is JSON of the form `{"<code>": "<revision>"}`. `(code, revision)` resolves to `editions.id` once per request. A missing or unknown entry gives `UnknownEdition`.
- **Rules version.** It comes from the WASM build (`RULES_VERSION`), never from the request.

```json
{
  "status": "ok",
  "rules_version": 1,
  "bundle_sha256": "<hex>",
  "query": "muthai tharu pathi",
  "results": [{
    "edition_code": "pilot-edition", "song_number": "6", "line_no": 1, "line_id": 6001, "source_revision": 1,
    "original_line": "முத்தைத்தரு பத்தித் திருநகை",
    "spans": [{ "start": 0, "end": 19, "unit": "utf16" }],
    "matched_text": "முத்தைத்தரு பத்தித்",
    "rank_tier": "approximate", "match_kind": "transliteration",
    "evidence": ["ordered_terms", "roman_skeleton", "token_coverage"],
    "score": 6873
  }],
  "songs": [{ "song_number": "6", "supporting_line_ids": [6001], "supporting_line_nos": [1], "score": 6873, "match_kind": "transliteration" }],
  "suggestions": []
}
```

- **`status`** is `"ok"` or `"no_confident_match"`, mapped from C10 `RankStatus`. Under `"no_confident_match"`, `results` and `songs` are empty, and `suggestions` uses the same shape as `results`.
- **`matched_text`** is the original text of each span, joined with ` … ` (U+0020 U+2026 U+0020).
- **`rank_tier`** and **`match_kind`** are the snake_case forms of C10 `Tier` and `MatchKind`. A cross-line song has `match_kind: "cross_line"`.
- **Spans** are converted from C10 byte spans with `span::bytes_to_utf16`.
- **Errors** have the form `{ "status": "error", "code", "message" }`:

| Code | HTTP status |
|---|---|
| `QueryTooLong` | 400 |
| `EmptyQuery` | 400 |
| `UnknownEdition` | 400 |
| `RateLimited` | 429 |
| `Timeout` | 504 |
| `Internal` | 500 |

## C12. Errors

```rust
pub enum AnalysisError {
    EmptyQuery,
    QueryTooLong { scalars: usize },
    InputTooLarge { bytes: usize },
    UnknownRulesVersion { version: u32 },
    StatsInvalid,
}
```

No public function panics on any `&str` input.

WASM exports never throw. They return either `{ "ok": true, "value": … }` or `{ "ok": false, "error": { "code": "<PascalCase variant>", …fields in snake_case } }`. For example: `{"ok": false, "error": {"code": "QueryTooLong", "scalars": 201}}`.

Input that fails to deserialize gives `{"code": "InvalidInput", "message": "…"}`. WASM also exports `RULES_VERSION: number` and `BUNDLE_SHA256: string`.

**WASM span input.** `verify(planJson, originalLine)` and `rank(planJson, candidates)` take native structures. Each span object in their input may carry `"unit": "byte"` or `"unit": "utf16"`. This lets a plan from `planQuery` (UTF-16 token spans) and candidates from the executor (byte alias spans) both pass through unchanged. Before calling Rust, the adapter does the following:

| Span | Text it indexes |
|---|---|
| `plan.tokens[*].span` | `plan.original` |
| `candidates[*].alias.span` | `candidates[*].original_text` |

- A `"utf16"` span is converted with `span::utf16_to_bytes` against the text it indexes.
- **Token spans** must convert, lie on `char` boundaries and satisfy `start <= end`. Otherwise the call gives `InvalidInput`.
- **Alias spans** are never rejected, because C10 already ignores an invalid alias span. A `"byte"` alias span passes through unchanged. A UTF-16 offset that `utf16_to_bytes` rejects becomes `original_text.len() + 1`, so the C10 alias-tier check ignores it exactly as Rust would.
- A `unit` other than `"byte"` or `"utf16"`, on any span, gives `InvalidInput`.

WASM output spans are always `"utf16"` (C18).

## C13. Rules bundle

`resources/rules/v1/bundle.toml` holds generic rules only, never edition aliases:

```toml
version = 1
profile = "literature"
unicode_version = "<pinned at T1.1>"
[spelling]   # C8; bidirectional; "$" = end anchor
pairs = [["am$", "um$", 200], ["e$", "ai$", 300], ["o", "oa", 400]]
[limits]
accept_threshold = 5000
short_query_threshold = 6500
```

The bundle is embedded with `include_str!`. `BUNDLE_SHA256` is computed in `build.rs` and is written to `rules_versions.bundle_sha256` when version 1 is registered (T4.1a).

## C14. Database schema and roles

`0001_init.sql` is the plan §4 DDL verbatim. `0002_stats_feedback.sql` adds:

```sql
CREATE TABLE term_stats (
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    edition_id bigint NOT NULL REFERENCES editions(id),
    term text NOT NULL CHECK (octet_length(term) <= 512),
    term_skeleton text NOT NULL,
    song_count integer NOT NULL CHECK (song_count > 0),
    PRIMARY KEY (rules_version, edition_id, term)
);
CREATE INDEX term_stats_skeleton ON term_stats (rules_version, edition_id, term_skeleton);
CREATE TABLE corpus_stats (
    rules_version integer NOT NULL REFERENCES rules_versions(version),
    edition_id bigint NOT NULL REFERENCES editions(id),
    song_count integer NOT NULL,
    rebuilt_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (rules_version, edition_id)
);
CREATE TABLE search_feedback (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    query text NOT NULL CHECK (char_length(query) <= 200),
    rules_version integer NOT NULL,
    line_id bigint REFERENCES song_lines(id) ON DELETE SET NULL,
    verdict text NOT NULL CHECK (verdict IN ('correct', 'wrong', 'missing')),
    note text CHECK (char_length(note) <= 1000)
);
```

`term_stats` and `corpus_stats` are computed per edition, because the search runs within one edition. Every read filters on `(rules_version, edition_id)`.

`0003_roles.sql` creates roles with no administrative memberships. It is run over a **direct** connection by the database owner. Passwords are never in the repository: operators set `LOGIN PASSWORD` out of band (see `docs/neon.md`).

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tamil_reader') THEN CREATE ROLE tamil_reader NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tamil_writer') THEN CREATE ROLE tamil_writer NOLOGIN; END IF;
END $$;
ALTER ROLE tamil_reader SET statement_timeout = '2s';
ALTER ROLE tamil_writer SET statement_timeout = '60s';
GRANT SELECT ON editions, rules_versions, songs, song_lines, line_search, song_search,
                line_aliases, alias_search, term_stats, corpus_stats TO tamil_reader;
GRANT INSERT ON search_feedback TO tamil_reader;                      -- no SELECT on feedback
GRANT SELECT, INSERT, UPDATE, DELETE ON songs, song_lines, song_commentary, line_search, song_search,
                line_aliases, alias_search, term_stats, corpus_stats TO tamil_writer;
GRANT SELECT, INSERT ON editions TO tamil_writer;
GRANT SELECT, INSERT, UPDATE ON rules_versions TO tamil_writer;
GRANT SELECT ON search_feedback TO tamil_writer;
```

On Neon, never create the application roles in the console, because console roles join `neon_superuser`. Create them with this SQL. There are three credentials: the owner (direct, migrations only), the writer (direct, imports and backfills), and the reader (pooled, search). All come from the process environment, and none is passed as a CLI argument or logged.

## C15. Candidate SQL

The files are `sql/candidates/{a_literal,b_compact,c_skeleton,c_opening,d_song,d_boundary,e_alias}.sql`. Each is one parameterized statement, with no `PREPARE`, session `SET` or temporary objects. Every branch takes `$2 = rules_version` and `$3 = edition_id`.

**Filters.** Every branch applies these filters **before any limit**:

```
k.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
```

**Projection.** Every branch returns the same columns, in this order. `<projection>` below stands for them.

```
l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
<branch> AS branch, <skeleton_distance_bp>, <variant_index>,
<alias_id>, <alias_span_start_byte>, <alias_span_end_byte>, <alias_matched_by>
```

The last six columns are `NULL` (typed `int`, `bigint` or `text`) where a branch does not set them. `branch` is `'a'` … `'e'`.

**Parameters.** The executor builds every parameter from the plan:

- `wrap(x)` is `'%' || like_escape(x) || '%'`.
- `like_escape` replaces `\` with `\\`, `%` with `\%` and `_` with `\_`. The default escape character `\` applies.

| Branch | When it runs | Inputs | Core predicate and order | Limit |
|---|---|---|---|---|
| A | `plan.literal` is not null | `$1` the literal | `strpos(k.normalized, $1) > 0`, ordered by `s.id, l.line_no` | 2000 |
| B | some compact pattern has at least 3 characters | `$1 text[]` of `wrap(p.text)` for those patterns | `k.compact_ascii LIKE ANY ($1)`, ordered by `l.id` | 200 |
| C | `plan.fuzzy_enabled` and `plan.skeleton_variants` is not empty | `$1 text[]` of the raw `skeleton_variants[i].text`. Array index = `variant_index` | See below | 100 |
| D boundary | One fragment with a key of length ≥8, or two Tamil fragments separated inside an unspaced Tamil-block string with compact length ≥8 | Wrapped first and last trigrams in `$1,$4` for compact or `$5,$6` for enabled skeleton. `$7` is the complete key. Unused slots are null | Consecutive eligible lyrics. Require compact crossing before the limit. For Latin use boundary-local trigrams, allowing the final two characters within the first four of the next line for boundary folds. Order by direct crossing, then local word similarity, then left ID | 50 pairs, 100 lines |
| D | Otherwise `plan.fragments.len() >= 2`, and every fragment has at least one non-null pattern | `$1 text[]` with one entry per fragment: `wrap(compact)` or `NULL`. `$4 text[]`, same length: `wrap(skeleton)` when `fuzzy_enabled` and the skeleton has at least 3 characters, else `NULL` | See below | 50 songs, 100 lines |
| E | always | `$1 text[]` of `wrap` over the compact patterns, or `'{}'` unless `tamil_only`. `$4 text[]` of `wrap` over the skeleton variants with at least 3 characters | See below | 100 |

**Opening-prefix supplement (CR-12).** For a single Latin token of 7–24 characters folded to ≤6, or a Tamil token (≥4 scalars) followed by a Latin token (≥4 characters), also run `c_opening`. Pass the literal skeleton, version, edition, Roman prefix or null, Tamil prefix or null, and wrapped second-token stems. Include the possible final ee fold (i) for a stem ending in e. Select up to eight eligible opening lines by distance then line ID. Require an exact Roman prefix or a Tamil prefix plus second-token evidence. Keep existing KNN rows for duplicates. Reserve literal slots for additional openings after distance-zero rows, retaining the 50 per variant and 100 global limits. Sort again by distance then ID. G3 requires the target within distance 3500 both with and without this supplement.

**Branch C batching (CR-14).** For at least four skeleton variants, dispatch two contiguous batches concurrently, with the first receiving the extra variant for odd counts. Each query retains up to 100 distinct lines. Restore original variant indices and retain the lowest (distance, variant index) per line. Take the first 100 ordered by (distance, line ID) before applying the opening supplement. A discarded line already trails 100 distinct lines in its own batch. As with separate branches, concurrent edits can be visible to one statement before the other.

**Branch C** has been checked on PostgreSQL 14. The KNN GiST scan is kept while the filters apply before the limit, and the tie cutoff kept 149 tied rows.

```sql
WITH v AS (SELECT variant, (ord - 1)::int AS variant_index
           FROM unnest($1::text[]) WITH ORDINALITY AS u(variant, ord)),
per_variant AS (
  SELECT c.line_id, v.variant_index, c.distance_bp,
         row_number() OVER (PARTITION BY v.variant_index ORDER BY c.distance_bp, c.line_id) AS rn
  FROM v CROSS JOIN LATERAL (
    SELECT k.line_id, round(((v.variant <<-> k.roman_skeleton) * 10000)::numeric)::int AS distance_bp
    FROM line_search k JOIN song_lines l ON l.id = k.line_id JOIN songs s ON s.id = l.song_id
    WHERE k.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
    ORDER BY v.variant <<-> k.roman_skeleton
    FETCH FIRST 60 ROWS WITH TIES) c),
best AS (SELECT DISTINCT ON (line_id) line_id, variant_index, distance_bp
         FROM per_variant WHERE rn <= 50
         ORDER BY line_id, distance_bp, variant_index),          -- variants are cost-ordered, so index breaks cost ties
winners AS (SELECT * FROM best ORDER BY distance_bp, line_id LIMIT 100)
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'c' AS branch, b.distance_bp AS skeleton_distance_bp, b.variant_index AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM winners b JOIN line_search k ON k.line_id = b.line_id AND k.rules_version = $2
JOIN song_lines l ON l.id = b.line_id JOIN songs s ON s.id = l.song_id
ORDER BY b.distance_bp, l.id;
```

**Branch D** returns the supporting lines of up to 50 songs. A song is included when every fragment matches at least one of its lyric lines. The cross-line rules themselves are applied in C10.

```sql
WITH f AS (SELECT (ord - 1)::int AS fragment_index, cp, sp
           FROM unnest($1::text[], $4::text[]) WITH ORDINALITY AS u(cp, sp, ord)),
-- Separate predicates allow parameterized trigram scans for both keys.
matches AS (
  SELECT k.line_id, k.source_revision, f.fragment_index
  FROM f JOIN line_search k ON k.rules_version = $2 AND k.compact_ascii LIKE f.cp
  WHERE f.cp IS NOT NULL
  UNION ALL
  SELECT k.line_id, k.source_revision, f.fragment_index
  FROM f JOIN line_search k ON k.rules_version = $2 AND k.roman_skeleton LIKE f.sp
  WHERE f.sp IS NOT NULL),
hits AS (
  SELECT DISTINCT s.id AS song_id, l.id AS line_id, k.fragment_index
  FROM matches k
  -- Keep each match a point lookup instead of scanning the lyric table.
  CROSS JOIN LATERAL (
    SELECT id, song_id FROM song_lines
    WHERE id = k.line_id AND line_kind = 'lyric' OFFSET 0
  ) l JOIN songs s ON s.id = l.song_id
  WHERE s.edition_id = $3 AND k.source_revision = s.revision),
songs_ok AS (
  SELECT song_id FROM hits GROUP BY song_id
  HAVING count(DISTINCT fragment_index) = cardinality($1::text[])
  ORDER BY song_id LIMIT 50),
lines AS (SELECT DISTINCT h.line_id FROM hits h JOIN songs_ok USING (song_id))
SELECT l.id AS line_id, s.id AS song_id, s.song_number, l.line_no, k.source_revision, l.original_text,
       k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton,
       'd' AS branch, NULL::int AS skeleton_distance_bp, NULL::int AS variant_index,
       NULL::bigint AS alias_id, NULL::int AS alias_span_start_byte, NULL::int AS alias_span_end_byte,
       NULL::text AS alias_matched_by
FROM lines x JOIN line_search k ON k.line_id = x.line_id AND k.rules_version = $2
JOIN song_lines l ON l.id = x.line_id JOIN songs s ON s.id = l.song_id
ORDER BY s.id, l.line_no
LIMIT 100;
```

**Branch E** returns approved aliases whose line has not changed since approval.

```sql
SELECT <projection with 'e', NULL, NULL, a.id, a.span_start_byte, a.span_end_byte,
        CASE WHEN x.compact_ascii LIKE ANY ($1::text[]) THEN 'compact' ELSE 'skeleton' END>
FROM alias_search x
JOIN line_aliases a ON a.id = x.alias_id
JOIN song_lines l ON l.id = a.line_id
JOIN songs s ON s.id = l.song_id
JOIN line_search k ON k.line_id = l.id AND k.rules_version = $2
WHERE x.rules_version = $2 AND s.edition_id = $3 AND l.line_kind = 'lyric' AND k.source_revision = s.revision
  AND a.review_state = 'approved'
  AND a.line_sha256 = encode(sha256(convert_to(l.original_text, 'UTF8')), 'hex')
  AND (x.compact_ascii LIKE ANY ($1::text[]) OR x.roman_skeleton LIKE ANY ($4::text[]))
ORDER BY l.id, a.id
LIMIT 100;
```

**Executor output.** The executor concatenates the rows of every branch that ran, in branch order A to E. Within a branch it keeps SQL order. It maps each row to a C10 `Candidate`, and passes the whole list to `rank`. Duplicate `line_id`s across branches are expected, and C10 deduplicates them.

## C16. Corpus manifest (importer input)

`<edition-dir>/manifest.json`:

```json
{ "code": "pilot-edition", "revision": "2026-12-01", "source_url": "https://…", "licence_terms": "…",
  "songs": [{ "song_number": "6", "title": "…", "temple": "…", "work_id": "thiruppugazh-6",
              "source_ref": "…", "file": "songs/0006.json" }] }
```

`songs/0006.json`:

```json
{ "raw_text": "…", "lines": [{ "line_no": 1, "stanza_no": null, "kind": "lyric", "text": "…", "synthetic": false }] }
```

- `manifest_sha256` is the SHA-256 of the manifest file's bytes.
- `line_no` runs 1..n with no gaps.
- `kind` takes the `song_lines.line_kind` values.

## C17. Fixtures and labels

All fixture files are UTF-8 JSONL, one case per line. Every case has `id`, `rule` (the contract row it exercises) and `source` (`"oracle"` or `"hand"`).

| Path | Fields beyond id, rule and source |
|---|---|
| `fixtures/unicode/normalize.jsonl` | `input`, `normalized`, `ranges`: `[{normalized: [a, b], original: [c, d]}]`, both in bytes |
| `fixtures/unicode/letters.jsonl` | `input` (normalized), `letters`, `diagnostics`: `[{kind: "stray_mark", byte_offset}]`. `letters` is the ordered array of the texts of the C3 `Letter` units; `Other` units, stray marks included, are left out. |
| `fixtures/unicode/tokens.jsonl` | `input`, `tokens`: native Token JSON, `[{text, script, span: {start, end, unit: "byte"}}]` |
| `fixtures/keys/v1.jsonl` | `line`, `normalized`, `compact_ascii`, `roman_key`, `roman_skeleton` |
| `fixtures/queries/v1.jsonl` | `query`, `stats` (native TermStats JSON), then either `expect` (a partial native `QueryPlan`: arrays match **exactly in order**, and objects match as a subset) or `expect_error` (a PascalCase variant name) |
| `fixtures/ranking/v1.jsonl` | `plan` (complete native `QueryPlan`), `candidates` (native `Candidate[]`), `expect` (native `Ranking`, compared exactly, byte spans) |
| `fixtures/search/*.jsonl` | `query`, `edition`, and one or more of: `expect_status` (C11); `expect_first: {song_number, line_no}`; `expect_top_k: {k, contains: [{song_number, line_no}]}`; `expect_no_results: true`; `expect_song: {song_number, match_kind, supporting_lines: [line_no]}`; `expected_spans: [{start, end, unit: "utf16"}]` |
| `benchmarks/thiruppugazh/labels/{dev,test}.jsonl` | See below |
| `benchmarks/thiruppugazh/labels/aliases.jsonl` | The frozen aliases of the final run (CR-16), without `rule` and `source`: `id`, `song_number`, `line_no`, `line_sha256`, `span_start_byte`, `span_end_byte`, `alias_text`. Ordered by `id`, the ID in the application database, because C10 breaks alias ties by it |

A label line:

```json
{ "id": "q0001", "query": "muthai tharu pathi", "category": "tanglish", "split": "dev", "song_family": "6",
  "edition_code": "pilot-edition", "edition_revision": "2026-12-01",
  "accept": [{ "song_number": "6", "line_no": 1, "spans": [{ "start": 0, "end": 19, "unit": "utf16" }] }],
  "accept_song": null, "confusable": [], "annotator": "r03",
  "review": { "state": "approved", "votes": [{ "reviewer": "r01", "verdict": "accept" }, { "reviewer": "r02", "verdict": "accept" }] },
  "alias_served": false }
```

- **Categories:** `exact`, `partial`, `spacing`, `tanglish`, `typo`, `literary`, `cross_line`, `negative` and `ambiguous`.
- A `negative` label has `accept: []`.
- **`confusable`** is an array of `{song_number, line_no}` natural keys: lines a reviewer judged plausible but wrong for the query. It may be empty, never lists an accepted line, and has no duplicates. Metrics do not read it; reports may.
- **`review`** is `{state, votes}`. `state` is one of `proposed`, `approved`, `disputed` or `rejected`. Each vote is `{reviewer, verdict}` with `verdict` one of `accept` or `reject`. A reviewer votes at most once per label and is never the label's `annotator`. The rules that move a label between states (double review, adjudication, κ) belong to Q.3. A verdict judges the proposed label as a whole. `votes` holds at most two entries; a completed double review contains exactly two independent verdicts from distinct reviewers. Q.3 computes κ from the original paired verdicts across all reviewed proposals in each category, before adjudication or approval filtering. Adjudication changes `state` only and preserves those verdicts.
- **Evaluation eligibility.** Working label files may contain any review state. Only labels with `review.state: "approved"` and a completed double review may appear in `dev.jsonl` or `test.jsonl` or count toward split minima. Q.4 enforces this.
- A `cross_line` label sets `accept_song: {song_number, supporting_lines}`.
- **`id`** is a code of ASCII letters, digits, `.`, `_` or `-`, and never the query itself, because reports print it (CR-16).
- **`alias_served`** is false until aliases exist. The final run sets it again from the frozen aliases (CR-16): a label is alias-served when an alias is on a song it accepts, whatever a system answers. A `negative` label never is, so a wrong answer that an alias causes always counts.
- **Negative labels.** A `negative` label's `song_family` is `neg-<id>`, a cluster of its own.
- **Gated classes.**
  - G4 (dev split): `tanglish` and `typo` for Hit@5 and candidate recall, `negative` for the false-confident rate, and `exact` for Hit@1.
  - G8 (test split): the same classes.
  - Every other class is reported with confidence intervals but not gated.
- **Split minima.** Q.4 enforces these per class:

  | Class | Dev at least | Test at least |
  |---|---|---|
  | `tanglish` | 150 | 100 |
  | `typo` | 120 | 100 |
  | `negative` | 100 | 80 |
  | `exact` | 50 | 40 |
- **Pinned family.** All labels of song family `6`, the opening-line spellings, are always in dev.

**Parity output** goes to `target/parity/<adapter>/<fixture-dir>/<file>.jsonl`. It holds one canonical JSON result per input case, in input order, in boundary JSON (UTF-16 spans). The native-byte expectations in `fixtures/queries` and `fixtures/ranking` are checked by Rust tests. Parity compares the adapters' boundary outputs with one another.

## C18. Wire format examples (native JSON)

These examples are normative. The canonical serializer sorts keys, and the examples are written unsorted for readability.

**`QueryPlan`** for `muthai tharu pathi` with `TermStats::empty()`:

```json
{"rules_version": 1, "original": "muthai tharu pathi", "normalized": "muthai tharu pathi", "scripts": ["latin"],
 "tokens": [{"text": "muthai", "script": "latin", "span": {"start": 0, "end": 6, "unit": "byte"}},
            {"text": "tharu", "script": "latin", "span": {"start": 7, "end": 12, "unit": "byte"}},
            {"text": "pathi", "script": "latin", "span": {"start": 13, "end": 18, "unit": "byte"}}],
 "tamil_only": false, "literal": null, "compact_patterns": [],
 "skeleton_variants": [
   {"text": "mutaitarupati", "cost": 0, "kind": "literal", "tokens": [
     {"text": "muthai", "compact": null, "skeleton": "mutai", "source_tokens": {"start": 0, "end": 1}},
     {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
     {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]},
   {"text": "mutetarupati", "cost": 300, "kind": "spelling", "tokens": [
     {"text": "muthe", "compact": null, "skeleton": "mute", "source_tokens": {"start": 0, "end": 1}},
     {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
     {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]}],
 "fragments": [{"token_index": 0, "compact": null, "skeleton": "mutai", "idf_bp": 10000, "ubiquitous": false},
               {"token_index": 1, "compact": null, "skeleton": "taru", "idf_bp": 10000, "ubiquitous": false},
               {"token_index": 2, "compact": null, "skeleton": "pati", "idf_bp": 10000, "ubiquitous": false}],
 "stats_song_count": 0, "fuzzy_enabled": true, "accept_threshold": 5000}
```

**`Candidate`**, as Branch C returns it:

```json
{"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
 "original_text": "முத்தைத்தரு பத்தித் திருநகை",
 "keys": {"normalized": "முத்தைத்தரு பத்தித் திருநகை", "compact_ascii": "muttYttarupattittirunakY",
          "roman_key": "muththaiththaru paththith thirunagai", "roman_skeleton": "mutaitarupatitirunakai"},
 "branch": "c", "skeleton_distance_bp": 714, "variant_index": 0, "alias": null}
```

The same `Candidate` as Branch E returns it would instead carry `"branch": "e", "skeleton_distance_bp": null, "variant_index": null, "alias": {"alias_id": 9, "span": {"start": 0, "end": 33, "unit": "byte"}, "matched_by": "skeleton"}`.

**`Ranking`** for that plan and that candidate:

```json
{"status": "ok",
 "results": [{"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
              "tier": "approximate", "match_kind": "transliteration", "score": 6873,
              "spans": [{"start": 0, "end": 55, "unit": "byte"}],
              "evidence": ["ordered_terms", "roman_skeleton", "token_coverage"]}],
 "songs": [{"song_id": 6, "song_number": "6", "score": 6873, "match_kind": "transliteration",
            "supporting_line_ids": [6001], "supporting_line_nos": [1]}],
 "suggestions": []}
```

**`TermStats`**: `{"song_count": 5, "terms": [["பெருமாளே", 5], ["பள்ளி", 1]]}`.

**Error envelope (WASM)**: `{"ok": false, "error": {"code": "QueryTooLong", "scalars": 201}}`.

**Boundary conversion (output).** The WASM adapter converts every `{"unit": "byte"}` span in its output to `{"unit": "utf16"}` against the text it indexes:

- `planQuery`: token spans against `original`;
- `verify`: spans against `originalLine`;
- `rank`: the spans of `results` and `suggestions` against the candidate's `original_text`.

It changes nothing else. Alias spans appear only in `Candidate`, which is input, so the input rules in C12 cover them.
