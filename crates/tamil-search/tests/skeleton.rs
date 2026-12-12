//! C7 `roman_skeleton`, version 1.
//!
//! Golden values come from `specs/contracts.md` C7 and were cross-checked with
//! `specs/reference/keys_oracle.py`; none were taken from this implementation.

use proptest::prelude::*;
use tamil_search::roman_skeleton;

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
