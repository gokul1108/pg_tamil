//! Query plan and bounded variants (C8).
//!
//! Every list is built in a fixed order and sorted by a total key, so the
//! plan is a pure function of the query and the statistics. There are no
//! hash maps and no floats.

use core::cmp::Reverse;
use core::ops::Range;
use std::collections::{BTreeSet, BinaryHeap};

use serde::{Deserialize, Serialize};
use tamil_core::{
    AnalysisError, RulesVersion, Script, Token, UnitKind, letters, normalize, tokenize_normalized,
};

use crate::bundle::{BUNDLE, SpellingPair};
use crate::stats::TermStats;
use crate::{compact_ascii, roman_key, roman_skeleton};

/// Max query length in scalars, after trimming `White_Space` (C1).
const MAX_QUERY_SCALARS: usize = 200;
/// Whole-query variants per key kind, including the literal (C1).
const MAX_VARIANTS: usize = 8;
/// Nonliteral spelling alternatives per Latin token (C1).
const MAX_ALTERNATIVES: usize = 3;
/// Spelling enumeration work cap, in states popped (C1).
const SPELLING_WORK_CAP: usize = 64;
/// A literal skeleton shorter than this raises the acceptance threshold (C1).
const SHORT_SKELETON_CHARS: usize = 6;
/// Fuzzy matching needs this many Latin letters, or the Tamil minimum (C1).
const FUZZY_MIN_LATIN_LETTERS: usize = 3;
/// Fuzzy matching needs this many Tamil letters, or the Latin minimum (C1).
const FUZZY_MIN_TAMIL_LETTERS: usize = 2;
/// Variant costs (C8).
const GEMINATION_COST: u32 = 300;
const ELISION_COST: u32 = 400;

const PULLI: char = '\u{0BCD}';
const VOWEL_SIGN_U: char = '\u{0BC1}';
/// Consonants that geminate at a boundary (C8).
const GEMINATING: [char; 4] = ['க', 'ச', 'த', 'ப'];
/// Hard consonants that elide a final `ு` (C8).
const HARD: [char; 6] = ['க', 'ச', 'ட', 'த', 'ப', 'ற'];

/// A query analysed for retrieval and ranking (C8). Native JSON is the serde
/// form; token spans are bytes into `original`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QueryPlan {
    pub rules_version: u32,
    /// The input, untouched.
    pub original: String,
    /// C2 normalization of the input.
    pub normalized: String,
    /// Distinct scripts of all C4 tokens, in order of first occurrence.
    pub scripts: Vec<Script>,
    /// Searchable tokens, in order; Latin text lowercased.
    pub tokens: Vec<Token>,
    /// Every searchable token is Tamil.
    pub tamil_only: bool,
    /// `normalized` when `tamil_only`, else `None`.
    #[serde(deserialize_with = "crate::types::required")]
    pub literal: Option<String>,
    /// Not LIKE-escaped, never empty strings.
    pub compact_patterns: Vec<Variant>,
    /// Never empty strings; the array index is the Branch C `variant_index`.
    pub skeleton_variants: Vec<Variant>,
    /// One per searchable token, in the order of `tokens`.
    pub fragments: Vec<Fragment>,
    /// N of the `TermStats` used (0 for `TermStats::empty()`).
    pub stats_song_count: u32,
    pub fuzzy_enabled: bool,
    pub accept_threshold: u16,
}

/// One whole-query variant, as encoded into one of the two lists (C8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Variant {
    pub text: String,
    pub cost: u16,
    pub kind: VariantKind,
    pub tokens: Vec<VariantToken>,
}

/// The kind of a variant. `kind_order` is the declaration order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VariantKind {
    Literal,
    Gemination,
    Elision,
    Spelling,
}

/// One token of a variant (C8).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VariantToken {
    /// The token as changed by this variant (Tamil normalized, Latin lowercased).
    pub text: String,
    /// `compact_ascii(text)` for Tamil tokens, `None` for Latin.
    #[serde(deserialize_with = "crate::types::required")]
    pub compact: Option<String>,
    /// `roman_skeleton(roman_key(text))` for Tamil, `roman_skeleton(text)` for Latin.
    pub skeleton: String,
    /// Indices into `QueryPlan.tokens`: length 2 after an elision merge, else 1.
    pub source_tokens: Range<usize>,
}

/// Per searchable token weights (C8, C10).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fragment {
    pub token_index: usize,
    #[serde(deserialize_with = "crate::types::required")]
    pub compact: Option<String>,
    pub skeleton: String,
    pub idf_bp: u16,
    pub ubiquitous: bool,
}

/// Work done while planning, for tests of the bounded caps.
#[doc(hidden)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PlanWork {
    /// States popped by the spelling enumeration (at most 64).
    pub spelling_pops: usize,
}

/// Plans a query (C8). Never panics.
///
/// Fails with `QueryTooLong` over 200 scalars after trimming `White_Space`
/// (checked before analysis), and with `EmptyQuery` when no searchable token
/// remains (C1).
pub fn plan_query(
    query: &str,
    v: RulesVersion,
    stats: &TermStats,
) -> Result<QueryPlan, AnalysisError> {
    plan_query_with_work(query, v, stats).map(|(plan, _)| plan)
}

/// [`plan_query`], also reporting the work done.
#[doc(hidden)]
pub fn plan_query_with_work(
    query: &str,
    v: RulesVersion,
    stats: &TermStats,
) -> Result<(QueryPlan, PlanWork), AnalysisError> {
    let scalars = query.trim().chars().count();
    if scalars > MAX_QUERY_SCALARS {
        return Err(AnalysisError::QueryTooLong { scalars });
    }

    let normalized = normalize(query, v);
    let all = tokenize_normalized(&normalized);

    let mut scripts: Vec<Script> = Vec::new();
    for (t, _) in &all {
        if !scripts.contains(&t.script) {
            scripts.push(t.script);
        }
    }

    // Searchable tokens, with C8 adjacency to the previous searchable token.
    let mut tokens: Vec<Token> = Vec::new();
    let mut literal: Vec<QTok> = Vec::new();
    let mut adjacent: Vec<bool> = Vec::new();
    let mut prev_end: Option<usize> = None;
    for (t, range) in all {
        let text = match t.script {
            Script::Tamil if has_letter(&t.text) => t.text,
            Script::Latin => {
                let lower = t.text.to_lowercase();
                if roman_skeleton(&lower).is_empty() {
                    continue;
                }
                lower
            }
            _ => continue,
        };
        let gap = prev_end.and_then(|end| normalized.text.get(end..range.start));
        adjacent.push(gap.is_some_and(|g| g.bytes().all(|b| b == b' ')));
        prev_end = Some(range.end);
        let i = tokens.len();
        literal.push(QTok {
            script: t.script,
            text: text.clone(),
            src: i..i + 1,
        });
        tokens.push(Token { text, ..t });
    }
    if tokens.is_empty() {
        return Err(AnalysisError::EmptyQuery);
    }

    // Whole-query variants in generation order: literal, sandhi, spelling.
    let mut whole: Vec<Whole> = vec![Whole {
        cost: 0,
        kind: VariantKind::Literal,
        toks: literal.clone(),
    }];
    whole.extend(sandhi_variants(&literal, &adjacent));
    let (spelling, spelling_pops) = spelling_variants(&literal);
    whole.extend(spelling);

    let compact_patterns = encode(&whole, compact_of, true);
    let skeleton_variants = encode(&whole, skeleton_of, false);

    let fragments = literal
        .iter()
        .enumerate()
        .map(|(i, t)| {
            let skeleton = t.skeleton();
            Fragment {
                token_index: i,
                compact: t.compact(),
                idf_bp: stats.idf_bp(&skeleton),
                ubiquitous: stats.df_ratio_ubiquitous(&skeleton),
                skeleton,
            }
        })
        .collect();

    let tamil_only = literal.iter().all(|t| t.script == Script::Tamil);
    let latin_letters: usize = literal
        .iter()
        .filter(|t| t.script == Script::Latin)
        .map(|t| t.text.chars().filter(|&c| is_latin_letter(c)).count())
        .sum();
    let tamil_letters: usize = literal
        .iter()
        .filter(|t| t.script == Script::Tamil)
        .map(|t| letter_count(&t.text))
        .sum();
    let fuzzy_enabled =
        latin_letters >= FUZZY_MIN_LATIN_LETTERS || tamil_letters >= FUZZY_MIN_TAMIL_LETTERS;
    let accept_threshold = if skeleton_of(&literal).len() < SHORT_SKELETON_CHARS {
        BUNDLE.short_query_threshold
    } else {
        BUNDLE.accept_threshold
    };

    let plan = QueryPlan {
        rules_version: u32::from(v),
        original: query.to_owned(),
        literal: tamil_only.then(|| normalized.text.clone()),
        normalized: normalized.text,
        scripts,
        tokens,
        tamil_only,
        compact_patterns,
        skeleton_variants,
        fragments,
        stats_song_count: stats.song_count(),
        fuzzy_enabled,
        accept_threshold,
    };
    Ok((plan, PlanWork { spelling_pops }))
}

/// A searchable token inside a whole-query variant.
#[derive(Debug, Clone, PartialEq, Eq)]
struct QTok {
    /// Tamil or Latin.
    script: Script,
    /// Tamil normalized, Latin lowercased, as changed by the variant.
    text: String,
    /// Indices into the plan's searchable tokens.
    src: Range<usize>,
}

impl QTok {
    fn is_tamil(&self) -> bool {
        self.script == Script::Tamil
    }

    /// C6 for Tamil; Latin is already lowercased.
    fn roman(&self) -> String {
        if self.is_tamil() {
            roman_key(&self.text)
        } else {
            self.text.clone()
        }
    }

    fn compact(&self) -> Option<String> {
        self.is_tamil().then(|| compact_ascii(&self.text))
    }

    fn skeleton(&self) -> String {
        roman_skeleton(&self.roman())
    }

    fn variant_token(&self) -> VariantToken {
        VariantToken {
            text: self.text.clone(),
            compact: self.compact(),
            skeleton: self.skeleton(),
            source_tokens: self.src.clone(),
        }
    }
}

/// A whole-query variant before encoding.
#[derive(Debug, Clone)]
struct Whole {
    cost: u32,
    kind: VariantKind,
    toks: Vec<QTok>,
}

/// Compact encoding: `compact_ascii` of the Tamil tokens, concatenated.
fn compact_of(toks: &[QTok]) -> String {
    toks.iter().filter_map(QTok::compact).collect()
}

/// Skeleton encoding: `roman_skeleton` of the romanized tokens joined by one
/// space. The skeleton is taken of the whole string, not per token, because
/// C7 deletes spaces before it collapses runs.
fn skeleton_of(toks: &[QTok]) -> String {
    let romans: Vec<String> = toks
        .iter()
        .map(QTok::roman)
        .filter(|r| !r.is_empty())
        .collect();
    roman_skeleton(&romans.join(" "))
}

/// Encodes every whole-query variant into one list (C8 "Encoding"): drop
/// empty encodings, sort by `(cost, text, kind_order, generation_order)`,
/// keep the first of each text, keep 8, then fill the tokens.
fn encode(whole: &[Whole], enc: fn(&[QTok]) -> String, tamil_tokens_only: bool) -> Vec<Variant> {
    let mut rows: Vec<(u32, String, VariantKind, usize)> = whole
        .iter()
        .enumerate()
        .filter_map(|(order, w)| {
            let text = enc(&w.toks);
            (!text.is_empty()).then_some((w.cost, text, w.kind, order))
        })
        .collect();
    rows.sort();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut out = Vec::new();
    for (cost, text, kind, order) in rows {
        if out.len() == MAX_VARIANTS {
            break;
        }
        if !seen.insert(text.clone()) {
            continue;
        }
        let tokens = whole
            .get(order)
            .map(|w| {
                w.toks
                    .iter()
                    .filter(|t| !tamil_tokens_only || t.is_tamil())
                    .map(QTok::variant_token)
                    .collect()
            })
            .unwrap_or_default();
        out.push(Variant {
            text,
            cost: u16::try_from(cost).unwrap_or(u16::MAX),
            kind,
            tokens,
        });
    }
    out
}

/// Sandhi variants (C8): boundaries in index order, gemination before
/// elision at each, only between adjacent tokens of the same script. Each
/// variant changes exactly one boundary of the literal.
fn sandhi_variants(literal: &[QTok], adjacent: &[bool]) -> Vec<Whole> {
    let mut out = Vec::new();
    for i in 1..literal.len() {
        let (Some(a), Some(b)) = (literal.get(i - 1), literal.get(i)) else {
            continue;
        };
        if a.script != b.script || !adjacent.get(i).copied().unwrap_or(false) {
            continue;
        }
        let replace = |first: usize, count: usize, tok: QTok, cost: u32, kind: VariantKind| {
            let mut toks = literal.to_vec();
            toks.splice(first..first + count, [tok]);
            Whole { cost, kind, toks }
        };
        if a.is_tamil() {
            if let Some(text) = gemination(&a.text, &b.text) {
                let tok = QTok { text, ..a.clone() };
                out.push(replace(
                    i - 1,
                    1,
                    tok,
                    GEMINATION_COST,
                    VariantKind::Gemination,
                ));
            }
            if let Some(text) = tamil_elision(&a.text, &b.text) {
                let tok = QTok {
                    script: Script::Tamil,
                    text,
                    src: a.src.start..b.src.end,
                };
                out.push(replace(i - 1, 2, tok, ELISION_COST, VariantKind::Elision));
            }
        } else if let Some(text) = latin_elision(&a.text, &b.text) {
            let tok = QTok { text, ..a.clone() };
            out.push(replace(i - 1, 1, tok, ELISION_COST, VariantKind::Elision));
        }
    }
    out
}

/// Gemination (C8): the second token begins with க ச த or ப. If the first
/// ends with that consonant + pulli, remove it; otherwise append it.
fn gemination(a: &str, b: &str) -> Option<String> {
    let c = b.chars().next().filter(|c| GEMINATING.contains(c))?;
    let geminate: String = [c, PULLI].iter().collect();
    Some(match a.strip_suffix(geminate.as_str()) {
        Some(stripped) => stripped.to_owned(),
        None => format!("{a}{geminate}"),
    })
}

/// Tamil elision (C8): the first token ends with a hard consonant + `ு` and
/// the second begins with an independent vowel V. Replace `ு` with V's sign,
/// drop V, and join the tokens.
///
/// The join can put V's sign before a stray mark that followed V (`கு எா`
/// gives `கெ` + U+0BBE), so the result is C2-normalized: variant token text
/// is "Tamil normalized" (C8) and the keys are derived from it.
fn tamil_elision(a: &str, b: &str) -> Option<String> {
    let stem = a.strip_suffix(VOWEL_SIGN_U)?;
    stem.chars().next_back().filter(|c| HARD.contains(c))?;
    let mut rest = b.chars();
    let sign = rest.next().and_then(vowel_sign)?;
    let joined = format!("{stem}{sign}{}", rest.as_str());
    Some(normalize(&joined, RulesVersion::V1).text)
}

/// The vowel sign of an independent vowel; empty for `அ`, which leaves the
/// inherent vowel.
fn vowel_sign(v: char) -> Option<&'static str> {
    Some(match v {
        'அ' => "",
        'ஆ' => "\u{0BBE}",
        'இ' => "\u{0BBF}",
        'ஈ' => "\u{0BC0}",
        'உ' => "\u{0BC1}",
        'ஊ' => "\u{0BC2}",
        'எ' => "\u{0BC6}",
        'ஏ' => "\u{0BC7}",
        'ஐ' => "\u{0BC8}",
        'ஒ' => "\u{0BCA}",
        'ஓ' => "\u{0BCB}",
        'ஔ' => "\u{0BCC}",
        _ => return None,
    })
}

/// Latin elision (C8): the first token is at least 2 characters, ends with
/// `u` preceded by an ASCII consonant, and the second begins with a vowel.
/// Drop the final `u`; the tokens are not joined.
fn latin_elision(a: &str, b: &str) -> Option<String> {
    let stem = a.strip_suffix('u')?;
    stem.chars()
        .next_back()
        .filter(|c| c.is_ascii_lowercase() && !"aeiou".contains(*c))?;
    b.chars().next().filter(|c| "aeiou".contains(*c))?;
    Some(stem.to_owned())
}

/// Spelling alternatives of one Latin token (C8, C13): sorted by
/// `(cost, new_token, occurrence_index)`, without the original or
/// duplicates, at most 3.
fn spelling_alternatives(t: &str, single_latin: bool) -> Vec<(u32, String)> {
    let mut alts: Vec<(u32, String, usize)> = Vec::new();
    for pair in BUNDLE.spelling_pairs {
        alternatives_of_pair(t, pair, &mut alts);
    }
    // Alternate conventions for ஞ, ற்ற and the leading glide before எ/ஏ.
    // Include these before sorting so the C1 cap still applies.
    if t.len() >= 5 && t.is_ascii() {
        for (old, new) in [("ny", "nj"), ("rr", "tr"), ("ye", "e")] {
            if (single_latin || old == "rr")
                && let Some(at) = t.find(old)
                && (old != "ye" || at == 0)
            {
                alts.push((300, t.replacen(old, new, 1), at));
            }
        }
    }
    alts.sort();
    let mut keep: Vec<(u32, String)> = Vec::new();
    for (cost, new, _) in alts {
        if keep.len() == MAX_ALTERNATIVES {
            break;
        }
        if new != t && !keep.iter().any(|(_, k)| *k == new) {
            keep.push((cost, new));
        }
    }
    keep
}

/// The alternatives one bidirectional pair gives. The longer side is tried
/// first: `ai$` gives `e$`, or else `e$` gives `ai$`; the unanchored scan
/// yields `o` at an `oa` and skips 2, or else `oa` at an `o` and skips 1.
fn alternatives_of_pair(t: &str, pair: &SpellingPair, out: &mut Vec<(u32, String, usize)>) {
    let cost = u32::from(pair.cost);
    let (from, to) = (
        pair.from.trim_end_matches('$'),
        pair.to.trim_end_matches('$'),
    );
    let anchored = pair.from.ends_with('$');
    let (long, short) = if to.len() > from.len() {
        (to, from)
    } else {
        (from, to)
    };
    let rewrite = |at: usize, old: &str, new: &str| -> Option<(u32, String, usize)> {
        let head = t.get(..at)?;
        let tail = t.get(at + old.len()..)?;
        Some((cost, format!("{head}{new}{tail}"), at))
    };
    if anchored {
        let hit = if t.ends_with(long) {
            rewrite(t.len() - long.len(), long, short)
        } else if t.ends_with(short) {
            rewrite(t.len() - short.len(), short, long)
        } else {
            None
        };
        out.extend(hit);
        return;
    }
    let mut j = 0;
    while let Some(rest) = t.get(j..) {
        let Some(c) = rest.chars().next() else {
            break;
        };
        if rest.starts_with(long) {
            out.extend(rewrite(j, long, short));
            j += long.len();
        } else if rest.starts_with(short) {
            out.extend(rewrite(j, short, long));
            j += short.len();
        } else {
            j += c.len_utf8();
        }
    }
}

/// Spelling variants, best first (C8), exactly as `spelling_variants` in
/// the oracle: a state is a choice vector with priority
/// `(total_cost, whole skeleton, choice_vector)`. At most 64 states are
/// popped, the all-zero state included. Returns the variants in pop order
/// and the number of pops.
fn spelling_variants(literal: &[QTok]) -> (Vec<Whole>, usize) {
    let single_latin = literal.iter().filter(|t| !t.is_tamil()).count() == 1;
    let choices: Vec<Vec<(u32, String)>> = literal
        .iter()
        .map(|t| {
            let mut c = vec![(0, t.text.clone())];
            if !t.is_tamil() {
                c.extend(spelling_alternatives(&t.text, single_latin));
            }
            c
        })
        .collect();
    if choices.iter().all(|c| c.len() == 1) {
        return (Vec::new(), 0);
    }

    let state = |vec: &[usize]| -> (u32, Vec<QTok>) {
        let mut cost = 0u32;
        let mut toks = literal.to_vec();
        for ((tok, &c), options) in toks.iter_mut().zip(vec).zip(&choices) {
            if let Some((add, text)) = options.get(c) {
                cost = cost.saturating_add(*add);
                tok.text.clone_from(text);
            }
        }
        (cost, toks)
    };
    let priority = |vec: Vec<usize>| -> Reverse<(u32, String, Vec<usize>)> {
        let (cost, toks) = state(&vec);
        Reverse((cost, skeleton_of(&toks), vec))
    };

    let start = vec![0usize; literal.len()];
    let mut seen: BTreeSet<Vec<usize>> = BTreeSet::new();
    seen.insert(start.clone());
    let mut heap = BinaryHeap::new();
    heap.push(priority(start));
    let mut out = Vec::new();
    let mut pops = 0;
    while pops < SPELLING_WORK_CAP {
        let Some(Reverse((_, _, vec))) = heap.pop() else {
            break;
        };
        pops += 1;
        if vec.iter().any(|&c| c != 0) {
            let (cost, toks) = state(&vec);
            out.push(Whole {
                cost,
                kind: VariantKind::Spelling,
                toks,
            });
        }
        for (i, options) in choices.iter().enumerate() {
            let Some(&c) = vec.get(i) else {
                continue;
            };
            if c + 1 < options.len() {
                let mut next = vec.clone();
                if let Some(slot) = next.get_mut(i) {
                    *slot = c + 1;
                }
                if seen.insert(next.clone()) {
                    heap.push(priority(next));
                }
            }
        }
    }
    (out, pops)
}

/// A Tamil token is searchable when it has at least one C3 letter.
fn has_letter(text: &str) -> bool {
    letter_count(text) > 0
}

/// The number of C3 `Letter` units.
fn letter_count(text: &str) -> usize {
    letters(text)
        .0
        .iter()
        .filter(|u| u.kind == UnitKind::Letter)
        .count()
}

/// A Latin letter per C4: ASCII letters and U+00C0–U+024F except × and ÷.
fn is_latin_letter(c: char) -> bool {
    c.is_ascii_alphabetic() || (('\u{00C0}'..='\u{024F}').contains(&c) && c != '×' && c != '÷')
}
