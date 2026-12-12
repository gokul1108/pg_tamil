//! C7 `roman_skeleton`, version 1.
//!
//! Golden values come from `specs/contracts.md` C7 and were cross-checked with
//! `specs/reference/keys_oracle.py`; none were taken from this implementation.

use proptest::prelude::*;
use std::ops::Range;

use tamil_search::{roman_skeleton, roman_skeleton_indexed};

/// Every golden row of the C7 table.
#[test]
fn c7_golden_rows() {
    let rows: &[(&str, &str)] = &[
        ("muthai tharu pathi", "mutaitarupati"),
        ("muththai tharu paththi", "mutaitarupati"),
        (
            "muththaiththaru paththith thirunagai",
            "mutaitarupatitirunakai",
        ),
        ("aththikkirai", "atikirai"),
        ("palli", "pali"),
        ("thamizh", "tamil"),
        ("pazhani", "palani"),
        ("palani", "palani"),
        ("endru", "enru"),
        ("thaayaar", "tayar"),
        ("aaae", "ae"),
        ("aae", "e"),
        ("aee", "ai"),
        ("paei", "pai"),
    ];
    for (input, want) in rows {
        assert_eq!(roman_skeleton(input), *want, "input {input:?}");
    }
}

#[test]
fn ay_is_not_folded() {
    assert_eq!(roman_skeleton("thaayaar"), "tayar");
}

#[test]
fn single_application_aaae() {
    assert_eq!(roman_skeleton("aaae"), "ae");
    // Not idempotent: the skeleton of the skeleton differs (C7).
    assert_eq!(roman_skeleton("ae"), "e");
}

/// Each step 4 rule is its own pass. A single combined pass would give
/// `ae`, `e` and `pei` respectively.
#[test]
fn vowel_rules_are_sequential_passes() {
    assert_eq!(roman_skeleton("aae"), "e");
    assert_eq!(roman_skeleton("aee"), "ai");
    assert_eq!(roman_skeleton("paei"), "pai");
}

/// Step 1: lowercase, then delete everything outside `a`–`z`.
#[test]
fn step1_lowercases_and_deletes_non_letters() {
    assert_eq!(roman_skeleton("MUTHAI THARU"), "mutaitaru");
    assert_eq!(roman_skeleton("é test 12"), "test");
    assert_eq!(roman_skeleton(""), "");
    assert_eq!(roman_skeleton("  12 !"), "");
}

/// Step 3 multi-character output and `h` deletion; step 6 `ntr`.
#[test]
fn x_expands_h_deleted_and_ntr() {
    assert_eq!(roman_skeleton("x"), "ks");
    assert_eq!(roman_skeleton("hah"), "a");
    assert_eq!(roman_skeleton("ntr"), "nr");
}

proptest! {
    #[test]
    fn output_is_lowercase_ascii_letters(s in any::<String>()) {
        let out = roman_skeleton(&s);
        prop_assert!(out.bytes().all(|b| b.is_ascii_lowercase()), "{out:?}");
    }
}

// ---------------------------------------------------------------------------
// `roman_skeleton_indexed` (C7 provenance, as amended by CR-8). Expected
// ranges are hand-derived from the C7 bullets; strings match the oracle.
// ---------------------------------------------------------------------------

fn idx(roman: &str, prov: &[Option<usize>]) -> (String, Vec<Range<usize>>) {
    roman_skeleton_indexed(roman, prov)
}

fn all_some(units: &[usize]) -> Vec<Option<usize>> {
    units.iter().copied().map(Some).collect()
}

/// `தமிழ்` → `roman_key` `thamizh`, bytes t h a → unit 0, m i → 1, z h → 2.
#[test]
fn indexed_thamizh_from_roman_key_shape() {
    let (s, r) = idx("thamizh", &all_some(&[0, 0, 0, 1, 1, 2, 2]));
    assert_eq!(s, "tamil");
    assert_eq!(r, vec![0..1, 0..1, 1..2, 1..2, 2..3]);
}

#[test]
fn indexed_digraph_takes_union() {
    let (s, r) = idx("th", &all_some(&[3, 4]));
    assert_eq!(s, "t");
    assert_eq!(r, vec![3..5]);
}

#[test]
fn indexed_x_to_ks_both_take_x_units() {
    let (s, r) = idx("x", &all_some(&[5]));
    assert_eq!(s, "ks");
    assert_eq!(r, vec![5..6, 5..6]);
}

/// CR-8: every emitted character takes the union of all matched characters.
#[test]
fn indexed_ei_to_ai_union() {
    let (s, r) = idx("ei", &all_some(&[0, 1]));
    assert_eq!(s, "ai");
    assert_eq!(r, vec![0..2, 0..2]);
}

/// CR-8: `ntr → nr`, both outputs take n ∪ t ∪ r.
#[test]
fn indexed_ntr_to_nr_union() {
    let (s, r) = idx("ntr", &all_some(&[0, 1, 2]));
    assert_eq!(s, "nr");
    assert_eq!(r, vec![0..3, 0..3]);
}

/// `பள்ளி` → `palli`: p a → 0, l → 1 (ள்), l i → 2. The `ll` run collapses.
#[test]
fn indexed_collapsed_run_takes_union() {
    let (s, r) = idx("palli", &all_some(&[0, 0, 1, 2, 2]));
    assert_eq!(s, "pali");
    assert_eq!(r, vec![0..1, 0..1, 1..3, 2..3]);
}

/// Sequential vowel passes carry unions forward: `aa → a`, then `ae → e`.
#[test]
fn indexed_sequential_vowel_passes_union() {
    let (s, r) = idx("aae", &all_some(&[0, 1, 2]));
    assert_eq!(s, "e");
    assert_eq!(r, vec![0..3]);
}

/// Deleted `h` and joining spaces (`None`) contribute nothing.
#[test]
fn indexed_deleted_characters_contribute_nothing() {
    let (s, r) = idx("hah", &all_some(&[0, 1, 2]));
    assert_eq!(s, "a");
    assert_eq!(r, vec![1..2]);

    let (s, r) = idx("pa la", &[Some(0), Some(0), None, Some(1), Some(1)]);
    assert_eq!(s, "pala");
    assert_eq!(r, vec![0..1, 0..1, 1..2, 1..2]);
}

/// A `None` letter stays in the string; in a merge it contributes nothing.
#[test]
fn indexed_none_letter_stays_and_contributes_nothing() {
    let (s, r) = idx("ei", &[None, Some(1)]);
    assert_eq!(s, "ai");
    assert_eq!(r, vec![1..2, 1..2]);
}

/// An output character with no `Some` source gets `e..e`, where `e` is the
/// end of the previous character's range, or 0 for the first.
#[test]
fn indexed_no_some_source_gets_empty_range() {
    let (s, r) = idx("ab", &[None, Some(4)]);
    assert_eq!(s, "ap");
    assert_eq!(r, vec![0..0, 4..5]);

    let (s, r) = idx("ab", &[Some(2), None]);
    assert_eq!(s, "ap");
    assert_eq!(r, vec![2..3, 3..3]);

    // Short `prov`: bytes past its end count as `None`.
    let (s, r) = idx("abc", &[Some(1)]);
    assert_eq!(s, "aps");
    assert_eq!(r, vec![1..2, 2..2, 2..2]);

    // All `None`, and empty `prov`.
    let (s, r) = idx("aa", &[None, None]);
    assert_eq!(s, "a");
    assert_eq!(r, vec![0..0]);
    let (s, r) = idx("ab", &[]);
    assert_eq!(s, "ap");
    assert_eq!(r, vec![0..0, 0..0]);
}

/// A multi-byte character's units are those on its bytes.
#[test]
fn indexed_multibyte_character_uses_its_bytes() {
    // `İ` (2 bytes) lowercases to `i` + U+0307; only `i` survives step 1.
    let (s, r) = idx("İx", &[Some(7), Some(7), Some(8)]);
    assert_eq!(s, "iks");
    assert_eq!(r, vec![7..8, 8..9, 8..9]);
}

/// Strategy: a Latin-ish roman string with a `roman_key_indexed`-shaped
/// provenance — non-decreasing units, `None` only on joining spaces.
fn roman_key_shaped() -> impl Strategy<Value = (String, Vec<Option<usize>>)> {
    prop::collection::vec(
        (
            prop::collection::vec(
                prop::sample::select(b"aeiouhntrzshcdgkbpjfqwxylm".to_vec()),
                1..4,
            ),
            any::<bool>(),
        ),
        0..12,
    )
    .prop_map(|groups| {
        let mut s = String::new();
        let mut prov = Vec::new();
        for (i, (bytes, space)) in groups.into_iter().enumerate() {
            if space && i > 0 {
                s.push(' ');
                prov.push(None);
            }
            for b in bytes {
                s.push(char::from(b));
                prov.push(Some(i));
            }
        }
        (s, prov)
    })
}

proptest! {
    #[test]
    fn indexed_ranges_are_monotone((roman, prov) in roman_key_shaped()) {
        let (s, ranges) = roman_skeleton_indexed(&roman, &prov);
        prop_assert_eq!(ranges.len(), s.len());
        for r in &ranges {
            // Every output character has a `Some` source for this shape.
            prop_assert!(r.start < r.end, "{:?}", ranges);
        }
        for w in ranges.windows(2) {
            prop_assert!(w[0].start <= w[1].start, "{:?}", ranges);
            prop_assert!(w[0].end <= w[1].end, "{:?}", ranges);
        }
    }

    #[test]
    fn indexed_string_equals_roman_skeleton(
        roman in any::<String>(),
        prov in prop::collection::vec(prop::option::of(any::<usize>()), 0..48),
    ) {
        let (s, ranges) = roman_skeleton_indexed(&roman, &prov);
        prop_assert_eq!(&s, &roman_skeleton(&roman));
        prop_assert_eq!(ranges.len(), s.len());
        let none = vec![None; roman.len()];
        prop_assert_eq!(roman_skeleton_indexed(&roman, &none).0, roman_skeleton(&roman));
        prop_assert_eq!(roman_skeleton_indexed(&roman, &[]).0, roman_skeleton(&roman));
    }
}
