//! C10 verified tiers and letter alignment (`verify`).
//!
//! Golden values come from `specs/contracts.md` C3, C5, C8 and C10, or are
//! derived by hand from their tables (every Tamil scalar used here is 3 UTF-8
//! bytes); none were taken from this implementation.

// The brief's tests compare spans with one-element range arrays (`[0..33]`),
// verbatim; `ByteSpan: PartialEq<Range<usize>>` makes that comparison exact.
#![allow(clippy::single_range_in_vec_init)]

use proptest::prelude::*;
use tamil_search::{
    ByteSpan, Evidence, QueryPlan, RulesVersion, TermStats, Tier, Variant, VariantKind, plan_query,
    verify,
};

const V1: RulesVersion = RulesVersion::V1;

fn plan(query: &str) -> QueryPlan {
    plan_query(query, V1, &TermStats::empty())
        .unwrap_or_else(|e| panic!("plan_query({query:?}) failed: {e}"))
}

// ---------------------------------------------------------------------------
// The brief's tests (phases.md T3.6), verbatim.
// ---------------------------------------------------------------------------

const L: &str = "முத்தைத்தரு பத்தித் திருநகை";
#[test]
fn compact_match_spans_whole_letters() {
    let v = verify(&plan("முத்தைத் தரு"), L).unwrap();
    assert_eq!(v.tier, Tier::Compact);
    assert_eq!(v.spans, [0..33]);
}
#[test]
fn literal_match_is_exact_original() {
    assert_eq!(
        verify(&plan("பத்தித் திருநகை"), L).unwrap().tier,
        Tier::ExactOriginal
    );
}
#[test]
fn gemination_variant_is_sandhi_tier() {
    assert_eq!(
        verify(&plan("முத்தை தரு"), L).unwrap().tier,
        Tier::SandhiRule
    );
}
#[test]
fn elision_variant_is_sandhi_tier() {
    let v = verify(&plan("அத்திக்கு இறை"), "அத்திக்கிறை சத்திச் சரவண").unwrap();
    assert_eq!(v.tier, Tier::SandhiRule);
    assert_eq!(v.spans, [0..33]);
}
#[test]
fn compact_hit_ending_mid_letter_is_rejected() {
    assert!(verify(&plan("பத்"), "பதி").is_none());
}
#[test]
fn mixed_query_never_compact_tier() {
    assert!(verify(&plan("muthai தரு"), L).is_none());
}
#[test]
fn pasted_decomposed_zwj_line_highlights_whole_letters() {
    let pasted = "க\u{0BC6}\u{200D}\u{0BBE}டு முருகா";
    let v = verify(&plan("கொடு"), pasted).unwrap();
    assert_eq!(v.tier, Tier::ExactNormalized);
    assert_eq!(v.spans, [0..18]);
}

/// `தமி தம`: the first `தம` is followed by `ி`, so it is not aligned. The
/// second starts after `தமி ` (3 scalars × 3 bytes + 1 space = 10 bytes).
#[test]
fn leftmost_aligned_occurrence_wins() {
    let v = verify(&plan("தம"), "தமி தம").unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [10..16]);
}

// ---------------------------------------------------------------------------
// Evidence (C10 verification table)
// ---------------------------------------------------------------------------

#[test]
fn evidence_follows_the_tier() {
    let cases: [(&str, &str, Tier, Evidence); 5] = [
        (
            "பத்தித் திருநகை",
            L,
            Tier::ExactOriginal,
            Evidence::LiteralSubstring,
        ),
        (
            "கொடு",
            "க\u{0BC6}\u{200D}\u{0BBE}டு முருகா",
            Tier::ExactNormalized,
            Evidence::LiteralSubstring,
        ),
        ("முத்தைத் தரு", L, Tier::Compact, Evidence::CompactSubstring),
        (
            "முத்தை தரு",
            L,
            Tier::SandhiRule,
            Evidence::GeminationVariant,
        ),
        (
            "அத்திக்கு இறை",
            "அத்திக்கிறை சத்திச் சரவண",
            Tier::SandhiRule,
            Evidence::ElisionVariant,
        ),
    ];
    for (query, line, tier, evidence) in cases {
        let v = verify(&plan(query), line).unwrap_or_else(|| panic!("{query:?} must verify"));
        assert_eq!(v.tier, tier, "{query:?}");
        assert_eq!(v.evidence, [evidence], "{query:?}");
    }
}

/// `பத்தித் திருநகை` starts after `முத்தைத்தரு ` (11 scalars + a space = 34
/// bytes) and is 14 Tamil scalars plus one space long (43 bytes). C4 agrees:
/// `முத்தைத்தரு பத்தித்` is `[0, 55)`, and ` திருநகை` adds 22 bytes.
#[test]
fn exact_original_span_is_the_occurrence() {
    let v = verify(&plan("பத்தித் திருநகை"), L).unwrap();
    assert_eq!(v.spans, [34..77]);
}

/// The gemination pattern `muttYttaru` covers `முத்தைத்தரு`: bytes `[0, 33)`.
#[test]
fn sandhi_span_maps_through_code_units() {
    let v = verify(&plan("முத்தை தரு"), L).unwrap();
    assert_eq!(v.spans, [0..33]);
}

// ---------------------------------------------------------------------------
// Letter alignment around conjuncts (C3, C10)
// ---------------------------------------------------------------------------

/// The first `ஷ` is the third scalar of the letter `க்ஷ` (bytes 6..9), so it
/// starts strictly inside a conjunct. The aligned one follows `க்ஷ ` (10 bytes).
#[test]
fn occurrence_inside_ksha_is_skipped() {
    let v = verify(&plan("ஷ"), "க்ஷ ஷ").unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [10..13]);
}

/// The first `ரீ` is the end of the letter `ஸ்ரீ` (bytes 6..12). The aligned
/// one follows `ஸ்ரீ ` (13 bytes).
#[test]
fn occurrence_inside_sri_is_skipped() {
    let v = verify(&plan("ரீ"), "ஸ்ரீ ரீ").unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [13..19]);
}

/// `க்` ends strictly inside `க்ஷ` (before `ஷ`), in the original, the
/// normalized line and the compact key (`kSa` has no code unit boundary
/// after `k`).
#[test]
fn occurrence_ending_inside_ksha_is_rejected() {
    assert!(verify(&plan("க்"), "க்ஷ").is_none());
}

#[test]
fn whole_conjunct_matches() {
    let v = verify(&plan("க்ஷ"), "அ க்ஷ").unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [4..13]);
}

// ---------------------------------------------------------------------------
// Crafted plans: `verify` takes any plan, so it must stay safe and exact.
// ---------------------------------------------------------------------------

fn crafted(literal: &str, compact: &[(&str, VariantKind)]) -> QueryPlan {
    let mut p = plan("பதி");
    p.literal = Some(literal.to_owned());
    p.compact_patterns = compact
        .iter()
        .map(|(text, kind)| Variant {
            text: (*text).to_owned(),
            cost: 0,
            kind: *kind,
            tokens: Vec::new(),
        })
        .collect();
    p
}

/// `பதி` encodes as `pa` + `ti`; `ati` starts inside the first letter.
#[test]
fn compact_hit_starting_mid_letter_is_rejected() {
    let p = crafted("ஙஙங", &[("ati", VariantKind::Literal)]);
    assert!(verify(&p, "பதி").is_none());
}

/// Tier 3 uses only the Literal compact pattern; Spelling is never a
/// verified tier.
#[test]
fn spelling_compact_pattern_is_not_a_verified_tier() {
    let p = crafted("ஙஙங", &[("pati", VariantKind::Spelling)]);
    assert!(verify(&p, "பதி").is_none());
}

/// Row 4: the first Gemination or Elision pattern in list order that hits
/// wins, whatever its kind.
#[test]
fn sandhi_patterns_are_tried_in_list_order() {
    let p = crafted(
        "ஙஙங",
        &[
            ("zzzz", VariantKind::Gemination),
            ("ti", VariantKind::Elision),
            ("pa", VariantKind::Gemination),
        ],
    );
    let v = verify(&p, "பதி").unwrap();
    assert_eq!(v.tier, Tier::SandhiRule);
    assert_eq!(v.evidence, [Evidence::ElisionVariant]);
    assert_eq!(v.spans, [3..9]);
}

#[test]
fn empty_patterns_never_hit() {
    let p = crafted(
        "",
        &[("", VariantKind::Literal), ("", VariantKind::Elision)],
    );
    assert!(verify(&p, "பதி").is_none());
    assert!(verify(&p, "").is_none());
}

#[test]
fn not_tamil_only_is_none_even_with_a_literal() {
    let mut p = plan("பதி");
    p.tamil_only = false;
    assert!(verify(&p, "பதி").is_none());
}

#[test]
fn verify_is_deterministic() {
    let p = plan("முத்தைத் தரு");
    assert_eq!(verify(&p, L), verify(&p, L));
}

#[test]
fn verified_native_json() {
    let v = verify(&plan("முத்தைத் தரு"), L).unwrap();
    let got = serde_json::to_string(&v).unwrap();
    assert_eq!(
        got,
        r#"{"tier":"compact","spans":[{"start":0,"end":33,"unit":"byte"}],"evidence":["compact_substring"]}"#
    );
    assert_eq!(v.spans, [ByteSpan { start: 0, end: 33 }]);
}

// ---------------------------------------------------------------------------
// No panics, and span invariants, on arbitrary input (C12).
// ---------------------------------------------------------------------------

fn arb_text() -> impl Strategy<Value = String> {
    let scalar = prop_oneof![
        6 => (0x0B80u32..=0x0BFF).prop_filter_map("scalar", char::from_u32),
        2 => prop::sample::select(vec![
            ' ', 'a', 'Z', '1', '-', '.', '\u{200D}', '\u{200C}', '\u{00A0}', 'ஶ', 'ஷ', 'ஸ',
            '\u{0BCD}', 'ர', 'ீ', 'க', 'ெ', 'ா', 'ள', '\u{0BD7}',
        ]),
        1 => any::<char>(),
    ];
    prop::collection::vec(scalar, 0..24).prop_map(|v| v.into_iter().collect())
}

fn is_mark(c: char) -> bool {
    matches!(c, '\u{0BBE}'..='\u{0BC2}' | '\u{0BC6}'..='\u{0BC8}' | '\u{0BCA}'..='\u{0BCD}' | '\u{0BD7}')
}

fn check_spans(line: &str, spans: &[ByteSpan]) -> Result<(), TestCaseError> {
    prop_assert!(!spans.is_empty());
    let mut prev_end = 0;
    for s in spans {
        prop_assert!(s.start < s.end && s.end <= line.len());
        prop_assert!(line.is_char_boundary(s.start) && line.is_char_boundary(s.end));
        prop_assert!(s.start >= prev_end, "sorted and non-overlapping");
        prev_end = s.end;
    }
    Ok(())
}

/// ExactOriginal spans are occurrences in the original line itself, so they
/// never start on a mark. Other tiers map through C2 provenance, where a
/// shared NFC group may start on one (see `normalized_span_may_start_on_a_mark`).
fn check_original_start(line: &str, v: &tamil_search::Verified) -> Result<(), TestCaseError> {
    if v.tier == Tier::ExactOriginal {
        for s in &v.spans {
            let first = line[s.start..].chars().next();
            prop_assert!(
                !first.is_some_and(is_mark),
                "ExactOriginal span starts on a mark"
            );
        }
    }
    Ok(())
}

proptest! {
    #[test]
    fn verify_never_panics(query in arb_text(), line in arb_text()) {
        if let Ok(p) = plan_query(&query, V1, &TermStats::empty())
            && let Some(v) = verify(&p, &line)
        {
            prop_assert!(p.tamil_only);
            check_spans(&line, &v.spans)?;
            check_original_start(&line, &v)?;
        }
    }

    #[test]
    fn verify_never_panics_on_crafted_plans(
        literal in arb_text(),
        compact in "[a-zA-Z]{0,8}",
        kind in prop::sample::select(vec![
            VariantKind::Literal, VariantKind::Gemination, VariantKind::Elision, VariantKind::Spelling,
        ]),
        line in arb_text(),
    ) {
        let p = crafted(&literal, &[(compact.as_str(), kind)]);
        if let Some(v) = verify(&p, &line) {
            check_spans(&line, &v.spans)?;
            check_original_start(&line, &v)?;
        }
    }

    #[test]
    fn query_found_in_its_own_line(query in arb_text()) {
        if let Ok(p) = plan_query(&query, V1, &TermStats::empty())
            && p.tamil_only
        {
            // A Tamil-only query always verifies against its own normalized text.
            let line = p.normalized.clone();
            let v = verify(&p, &line);
            prop_assert!(v.is_some(), "{:?} must verify against itself", line);
        }
    }
}

/// C2: `\u{0BCD}\u{0340}அ` normalizes to `\u{0BCD}\u{0300}அ`, one shared NFC
/// group for the first two scalars. An aligned ExactNormalized hit for
/// `\u{0300}அ` maps through that group to `[0,8)`, which starts on pulli.
#[test]
fn normalized_span_may_start_on_a_mark() {
    let v = verify(&plan("\u{0300}அ"), "\u{0BCD}\u{0340}அ").unwrap();
    assert_eq!(v.tier, Tier::ExactNormalized);
    assert_eq!(v.spans, [0..8]);
}

/// `ஷ` occurs unaligned inside every `க்ஷ` and once aligned at the end: every
/// interior occurrence is skipped. (The conjunct lookup is a binary search.)
#[test]
fn every_conjunct_interior_is_skipped() {
    let line = format!("{} ஷ", "க்ஷ".repeat(2_000));
    let v = verify(&plan("ஷ"), &line).unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [line.len() - 3..line.len()]);
}

/// C10: an occurrence may not end before U+0BD7. `க\u{0BD7} க`: the first `க`
/// is followed by U+0BD7 and is skipped; the second, at [7,10), is aligned.
#[test]
fn au_length_mark_blocks_alignment() {
    let v = verify(&plan("க"), "க\u{0BD7} க").unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [7..10]);
    // `கெள\u{0BD7}` normalizes to `கௌ\u{0BD7}` (CR-9: U+0BD7 does not block
    // the bare-ள fold); `கௌ` there ends before U+0BD7, so not ExactNormalized.
    let tier = verify(&plan("கௌ"), "கெள\u{0BD7}").map(|v| v.tier);
    assert_ne!(tier, Some(Tier::ExactNormalized));
}

/// Overlapping candidates: `தமி` repeated, then `தம`; only the final `தம`
/// is aligned (every earlier one is followed by `ி`).
#[test]
fn overlapping_unaligned_occurrences_are_all_skipped() {
    let line = format!("{}தம", "தமி".repeat(500));
    let v = verify(&plan("தம"), &line).unwrap();
    assert_eq!(v.tier, Tier::ExactOriginal);
    assert_eq!(v.spans, [line.len() - 6..line.len()]);
}
