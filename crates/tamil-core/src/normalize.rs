//! Search normalization, rules version 1 (C2).

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::canonical_combining_class;

use crate::{OffsetMap, RulesVersion};

/// The Unicode version of the pinned `unicode-normalization` tables.
pub const UNICODE_VERSION: &str = "18.0.0";

/// Normalized text and its map back to the original input (C2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Normalized {
    pub text: String,
    pub map: OffsetMap,
}

/// A scalar with its provenance: an interval `[start, end)` of original bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Scalar {
    c: char,
    start: usize,
    end: usize,
}

impl Scalar {
    fn with(self, c: char) -> Scalar {
        Scalar { c, ..self }
    }
}

/// The smallest interval containing every provenance in `s`, as a template
/// scalar (its `c` is a placeholder).
fn union(s: &[Scalar]) -> Scalar {
    let start = s.iter().map(|x| x.start).min().unwrap_or(0);
    let end = s.iter().map(|x| x.end).max().unwrap_or(start);
    Scalar { c: ' ', start, end }
}

/// Search normalization (C2). Never panics.
pub fn normalize(input: &str, v: RulesVersion) -> Normalized {
    // Only rules version 1 exists (C1).
    let _ = v;
    let s: Vec<Scalar> = input
        .char_indices()
        .map(|(i, c)| Scalar {
            c,
            start: i,
            end: i + c.len_utf8(),
        })
        .collect();
    let s = nfc_by_group(&s); // step 1
    let s: Vec<Scalar> = s.into_iter().filter(|x| !is_invisible(x.c)).collect(); // step 2
    let s = nfc_by_group(&s); // step 3
    let s = tamil_folds(&s); // step 4
    let s = editorial_punctuation(&s); // step 5
    let s = spaces(&s); // step 6
    let (text, map) = OffsetMap::from_scalars(s.into_iter().map(|x| (x.c, x.start, x.end)));
    Normalized { text, map }
}

// ---- Steps 1 and 3: NFC by group ----

fn nfc(chars: &[char]) -> Vec<char> {
    chars.iter().copied().nfc().collect()
}

/// Segment boundaries: a segment is a class-0 scalar plus the nonzero-class
/// scalars after it; a leading nonzero run is a segment of its own.
fn segments(s: &[Scalar]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut seg_start = 0;
    for (i, x) in s.iter().enumerate() {
        if i > 0 && canonical_combining_class(x.c) == 0 {
            out.push((seg_start, i));
            seg_start = i;
        }
    }
    if !s.is_empty() {
        out.push((seg_start, s.len()));
    }
    out
}

// Verified against every scalar in the pinned tables below.
const MAX_CANONICAL_DECOMPOSITION: usize = 4;

/// Keep a bounded representative of NFC(G) for future boundary comparisons.
/// By canonical equivalence we can normalize NFC(G) + B. Only the last starter
/// and its following marks (or all marks if there is no starter) can interact.
///
/// Within each class, canonical ordering is stable. Of the first four marks,
/// at most three can compose into a starter, even after later reordering.
/// Thus at least one remains to block every omitted mark of that class. The
/// omitted marks stay after that blocker, before any new marks of their class,
/// on both sides of the C2 comparison. They cannot hide an order inversion.
fn retain_nfc_tail(nfc: &mut Vec<char>) -> bool {
    let len = nfc.len();
    if len <= MAX_CANONICAL_DECOMPOSITION {
        return false;
    }
    if let Some(last) = nfc.iter().rposition(|&c| canonical_combining_class(c) == 0) {
        nfc.drain(..last);
    }
    let mut prev_class = 0;
    let mut count = 0;
    nfc.retain(|&c| {
        let class = canonical_combining_class(c);
        if class != prev_class {
            prev_class = class;
            count = 0;
        }
        count += 1;
        count <= MAX_CANONICAL_DECOMPOSITION
    });
    nfc.len() < len
}

fn nfc_by_group(s: &[Scalar]) -> Vec<Scalar> {
    let chars: Vec<char> = s.iter().map(|x| x.c).collect();
    let mut out = Vec::with_capacity(s.len());
    let mut segs = segments(s).into_iter();
    let Some((mut g_start, first_end)) = segs.next() else {
        return out;
    };
    // Each boundary normalizes at most a bounded tail plus one new segment.
    // Rebuild a shortened group only once, at emission. These ranges are
    // disjoint, so even with canonical sorting the total is O(n log n).
    let mut emit = |start: usize, end: usize, mut tail: Vec<char>, shortened: bool| {
        if shortened {
            tail = nfc(&chars[start..end]);
        }
        emit_group(&s[start..end], &tail, &mut out);
    };
    let mut tail = nfc(&chars[g_start..first_end]);
    let mut shortened = false;
    for (b_start, b_end) in segs {
        shortened |= retain_nfc_tail(&mut tail);
        let b_nfc = nfc(&chars[b_start..b_end]);
        let separate = tail.iter().chain(&b_nfc).copied();
        let joined: Vec<char> = separate.clone().nfc().collect();
        if separate.eq(joined.iter().copied()) {
            emit(g_start, b_start, tail, shortened);
            g_start = b_start;
            tail = b_nfc;
            shortened = false;
        } else {
            tail = joined;
        }
    }
    emit(g_start, s.len(), tail, shortened);
    out
}

fn emit_group(group: &[Scalar], group_nfc: &[char], out: &mut Vec<Scalar>) {
    let unchanged =
        group.len() == group_nfc.len() && group.iter().zip(group_nfc).all(|(x, &c)| x.c == c);
    if unchanged {
        out.extend_from_slice(group);
    } else {
        let u = union(group);
        out.extend(group_nfc.iter().map(|&c| u.with(c)));
    }
}

// ---- Step 2: invisible characters ----

fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{00AD}' | '\u{FEFF}' | '\u{2060}'
    )
}

// ---- Tamil inventory (C3, C5) ----

const SHA: char = '\u{0BB6}'; // ஶ
const SA: char = '\u{0BB8}'; // ஸ
const LLA: char = '\u{0BB3}'; // ள
const O_IND: char = '\u{0B92}'; // ஒ
const AU_IND: char = '\u{0B94}'; // ஔ
const AA_SIGN: char = '\u{0BBE}'; // ா
const E_SIGN: char = '\u{0BC6}'; // ெ
const EE_SIGN: char = '\u{0BC7}'; // ே
const O_SIGN: char = '\u{0BCA}'; // ொ
const OO_SIGN: char = '\u{0BCB}'; // ோ
const AU_SIGN: char = '\u{0BCC}'; // ௌ
const PULLI: char = '\u{0BCD}'; // ்
const AYTHAM: char = '\u{0B83}'; // ஃ

/// The 22 consonants of C5: the 18 Tamil consonants and ஜ ஷ ஸ ஹ.
fn is_consonant(c: char) -> bool {
    matches!(
        c,
        'க' | 'ங'
            | 'ச'
            | 'ஞ'
            | 'ட'
            | 'ண'
            | 'த'
            | 'ந'
            | 'ப'
            | 'ம'
            | 'ய'
            | 'ர'
            | 'ல'
            | 'வ'
            | 'ழ'
            | 'ள'
            | 'ற'
            | 'ன'
            | 'ஜ'
            | 'ஷ'
            | 'ஸ'
            | 'ஹ'
    )
}

/// The 11 vowel signs of C5.
fn is_vowel_sign(c: char) -> bool {
    matches!(c, '\u{0BBE}'..='\u{0BC2}' | '\u{0BC6}'..='\u{0BC8}' | '\u{0BCA}'..='\u{0BCC}')
}

/// The 12 independent vowels of C5.
fn is_independent_vowel(c: char) -> bool {
    matches!(c, '\u{0B85}'..='\u{0B8A}' | '\u{0B8E}'..='\u{0B90}' | '\u{0B92}'..='\u{0B94}')
}

// ---- Step 4: Tamil folds ----

/// C in the fold patterns: a C5 consonant or ஶ.
fn is_fold_consonant(c: char) -> bool {
    is_consonant(c) || c == SHA
}

/// How a C is emitted: ஶ becomes ஸ.
fn emit_consonant(c: char) -> char {
    if c == SHA { SA } else { c }
}

/// A ள at `i` not followed by pulli or a C5 vowel sign.
fn is_bare_la(s: &[Scalar], i: usize) -> bool {
    let is_la = s.get(i).is_some_and(|x| x.c == LLA);
    let next_is_mark = s
        .get(i + 1)
        .is_some_and(|x| x.c == PULLI || is_vowel_sign(x.c));
    is_la && !next_is_mark
}

fn tamil_folds(s: &[Scalar]) -> Vec<Scalar> {
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    let char_at = |k: usize| s.get(k).map(|x| x.c);
    while let Some(&x) = s.get(i) {
        if is_fold_consonant(x.c) {
            // C + ா + ெ → C + ொ; C + ா + ே → C + ோ
            let o_sign = match (char_at(i + 1), char_at(i + 2)) {
                (Some(AA_SIGN), Some(E_SIGN)) => Some(O_SIGN),
                (Some(AA_SIGN), Some(EE_SIGN)) => Some(OO_SIGN),
                // C + ெ + bare ள → C + ௌ
                (Some(E_SIGN), Some(LLA)) if is_bare_la(s, i + 2) => Some(AU_SIGN),
                _ => None,
            };
            if let (Some(sign), Some(matched)) = (o_sign, s.get(i..i + 3)) {
                let u = union(matched);
                out.push(u.with(emit_consonant(x.c)));
                out.push(u.with(sign));
                i += 3;
                continue;
            }
        }
        if x.c == O_IND && is_bare_la(s, i + 1) {
            // ஒ + bare ள → ஔ
            if let Some(matched) = s.get(i..i + 2) {
                out.push(union(matched).with(AU_IND));
                i += 2;
                continue;
            }
        }
        // ஶ anywhere else → ஸ
        out.push(x.with(emit_consonant(x.c)));
        i += 1;
    }
    out
}

// ---- Step 5: editorial punctuation ----

fn is_dot(c: char) -> bool {
    c == '.' || c == '\u{2026}'
}

fn is_dash(c: char) -> bool {
    matches!(c, '-' | '\u{2013}' | '\u{2014}')
}

/// Whether a complete Tamil letter (C3) ends just before index `i`.
fn letter_ends_before(s: &[Scalar], i: usize) -> bool {
    let Some(prev) = i.checked_sub(1).and_then(|k| s.get(k)) else {
        return false;
    };
    let c = prev.c;
    if is_consonant(c) || is_independent_vowel(c) || c == AYTHAM {
        return true;
    }
    if is_vowel_sign(c) || c == PULLI {
        // Consonant + at most one sign. ஸ்ரீ and க்ஷ(+sign) also end this way.
        return i
            .checked_sub(2)
            .and_then(|k| s.get(k))
            .is_some_and(|x| is_consonant(x.c));
    }
    false
}

/// Whether a complete Tamil letter (C3) starts at index `i`.
fn letter_starts_at(s: &[Scalar], i: usize) -> bool {
    s.get(i)
        .is_some_and(|x| is_consonant(x.c) || is_independent_vowel(x.c) || x.c == AYTHAM)
}

fn editorial_punctuation(s: &[Scalar]) -> Vec<Scalar> {
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    while let Some(&x) = s.get(i) {
        if is_dot(x.c) {
            let run = s.get(i..).unwrap_or_default();
            let n = run.iter().take_while(|y| is_dot(y.c)).count();
            if n >= 2 {
                out.push(union(run.get(..n).unwrap_or_default()).with(' '));
            } else {
                out.push(x);
            }
            i += n.max(1);
            continue;
        }
        if is_dash(x.c) && letter_ends_before(s, i) && letter_starts_at(s, i + 1) {
            out.push(x.with(' '));
        } else {
            out.push(x);
        }
        i += 1;
    }
    out
}

// ---- Step 6: spaces ----

fn is_space(c: char) -> bool {
    let en_quad_to_hair_space = ('\u{2000}'..='\u{200A}').contains(&c);
    en_quad_to_hair_space
        || matches!(
            c,
            ' ' | '\t' | '\n' | '\r' | '\u{00A0}' | '\u{202F}' | '\u{205F}' | '\u{3000}'
        )
}

fn spaces(s: &[Scalar]) -> Vec<Scalar> {
    let mut out: Vec<Scalar> = Vec::with_capacity(s.len());
    let mut i = 0;
    while let Some(&x) = s.get(i) {
        if is_space(x.c) {
            let run = s.get(i..).unwrap_or_default();
            let n = run.iter().take_while(|y| is_space(y.c)).count().max(1);
            let at_edge = out.is_empty() || i + n >= s.len();
            if !at_edge {
                out.push(union(run.get(..n).unwrap_or_default()).with(' '));
            }
            i += n;
            continue;
        }
        out.push(x);
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn unicode_version_is_the_pinned_tables() {
        let (a, b, c) = unicode_normalization::UNICODE_VERSION;
        assert_eq!(UNICODE_VERSION, format!("{a}.{b}.{c}"));
    }

    fn scalars(input: &str) -> Vec<Scalar> {
        input
            .char_indices()
            .map(|(i, c)| Scalar {
                c,
                start: i,
                end: i + c.len_utf8(),
            })
            .collect()
    }

    #[test]
    fn canonical_decomposition_bound_holds_for_pinned_tables() {
        for c in char::MIN..=char::MAX {
            let mut len = 0;
            unicode_normalization::char::decompose_canonical(c, |_| len += 1);
            assert!(len <= MAX_CANONICAL_DECOMPOSITION, "{c:?}");
        }
    }

    // Original C2 implementation, including the full growing-prefix comparison.
    fn reference_nfc_by_group(s: &[Scalar]) -> Vec<Scalar> {
        let chars: Vec<char> = s.iter().map(|x| x.c).collect();
        let mut out = Vec::with_capacity(s.len());
        let mut segs = segments(s).into_iter();
        let Some((mut g_start, mut g_end)) = segs.next() else {
            return out;
        };
        let mut g_nfc = nfc(&chars[g_start..g_end]);
        for (b_start, b_end) in segs {
            let b_nfc = nfc(&chars[b_start..b_end]);
            let joined = nfc(&chars[g_start..b_end]);
            let separate = g_nfc.len() + b_nfc.len() == joined.len()
                && g_nfc.iter().chain(b_nfc.iter()).eq(joined.iter());
            if separate {
                emit_group(&s[g_start..g_end], &g_nfc, &mut out);
                g_start = b_start;
                g_nfc = b_nfc;
            } else {
                g_nfc = joined;
            }
            g_end = b_end;
        }
        emit_group(&s[g_start..g_end], &g_nfc, &mut out);
        out
    }

    #[test]
    fn shortened_tails_match_reference_at_later_boundaries() {
        for run in [
            "\u{0F73}",
            "\u{0F75}",
            "\u{0F81}",
            "\u{0F73}\u{0F75}\u{0F81}",
        ] {
            // Exercise both leading marks and a starter with blocked marks,
            // then an ordinary starter boundary and a composing jamo pair.
            for prefix in ["", "Å\u{0315}", "A\u{0305}\u{0301}\u{0301}\u{0301}\u{0301}"] {
                let s = format!("{prefix}{}\u{0323}\u{1100}\u{1161}", run.repeat(32));
                let input = scalars(&s);
                assert_eq!(nfc_by_group(&input), reference_nfc_by_group(&input));
            }
        }
    }

    fn boundary_string() -> impl Strategy<Value = String> {
        let ch = prop_oneof![
            2 => any::<char>(),
            3 => proptest::char::range('\u{0300}', '\u{036F}'),
            2 => proptest::char::range('\u{0F71}', '\u{0F84}'),
            5 => proptest::sample::select(vec!['\u{0F73}', '\u{0F75}', '\u{0F81}']),
            2 => proptest::char::range('\u{1100}', '\u{11C2}'),
            2 => proptest::char::range('\u{0BBE}', '\u{0BCD}'),
            1 => Just('\u{0BD7}'),
            2 => proptest::sample::select(vec![
                '\u{200B}', '\u{200C}', '\u{200D}', '\u{00AD}', '\u{FEFF}', '\u{2060}',
            ]),
            2 => proptest::sample::select(vec!['A', 'Å', 'ậ', '\u{0301}', '\u{0323}']),
        ];
        proptest::collection::vec(ch, 0..=64).prop_map(|v| v.into_iter().collect())
    }

    proptest! {
        #[test]
        fn group_nfc_matches_reference_with_provenance(s in boundary_string()) {
            let input = scalars(&s);
            let mut first = nfc_by_group(&input);
            prop_assert_eq!(&first, &reference_nfc_by_group(&input));
            first.retain(|x| !is_invisible(x.c));
            prop_assert_eq!(nfc_by_group(&first), reference_nfc_by_group(&first));
        }

        /// The concatenation of NFC(G) over groups is NFC of the whole string.
        #[test]
        fn group_nfc_equals_whole_nfc(s in "[\u{0B80}-\u{0BFF}a-z\u{0300}-\u{0316}\u{1100}-\u{1112}\u{1161}-\u{1175}\u{11A8}-\u{11C2}\u{200D} ]{0,48}") {
            let by_group: String = nfc_by_group(&scalars(&s)).iter().map(|x| x.c).collect();
            let whole: String = s.nfc().collect();
            prop_assert_eq!(by_group, whole);
        }
    }
}
