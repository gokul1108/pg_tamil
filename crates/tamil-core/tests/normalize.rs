//! T1.1: search normalization and offset map (C2).

use proptest::prelude::*;
use tamil_core::{RulesVersion, normalize};
use unicode_normalization::UnicodeNormalization;

const V1: RulesVersion = RulesVersion::V1;

// ---- Tests from phases.md T1.1, verbatim ----

#[test]
fn nfc_composes_o_sign() {
    let n = normalize("\u{0B95}\u{0BC6}\u{0BBE}", V1);
    assert_eq!(n.text, "\u{0B95}\u{0BCA}");
    assert_eq!(n.map.to_original(n.text.len()), 9);
}

#[test]
fn joiner_inside_split_vowel_recomposes() {
    let s = "\u{0B95}\u{0BC6}\u{200D}\u{0BBE}";
    let n = normalize(s, V1);
    assert_eq!(n.text, "கொ");
    assert_eq!(n.map.to_original_range(0..n.text.len()), 0..12);
}

#[test]
fn removes_zwj_and_keeps_map_endpoints() {
    let s = "த\u{200D}மிழ்";
    let n = normalize(s, V1);
    assert_eq!(n.text, "தமிழ்");
    assert_eq!(n.map.to_original(n.text.len()), s.len());
}

#[test]
fn nbsp_and_runs_collapse() {
    assert_eq!(normalize(" முருகா\u{00A0}\u{00A0}வா ", V1).text, "முருகா வா");
}

#[test]
fn folds_sha_to_sa() {
    assert_eq!(normalize("ஶ்ரீ", V1).text, "ஸ்ரீ");
}

#[test]
fn folds_e_la_to_au_only_for_bare_la() {
    assert_eq!(normalize("கெள", V1).text, "கௌ");
    assert_eq!(normalize("கெள்", V1).text, "கெள்");
    assert_eq!(normalize("கெளி", V1).text, "கெளி");
    assert_eq!(normalize("ஒள", V1).text, "ஔ");
    assert_eq!(normalize("ஒளி", V1).text, "ஒளி");
}

#[test]
fn reorders_aa_e_to_o() {
    assert_eq!(normalize("க\u{0BBE}\u{0BC6}", V1).text, "கொ");
}

#[test]
fn bare_la_requires_no_following_sign() {
    assert_eq!(normalize("கெளெள", V1).text, "கெளௌ");
}

#[test]
fn ellipsis_run_becomes_space_single_kept() {
    assert_eq!(normalize("முருகா......வா", V1).text, "முருகா வா");
    assert_eq!(normalize("முருகா…வா", V1).text, "முருகா…வா");
}

#[test]
fn dash_between_tamil_letters_only() {
    assert_eq!(normalize("முருகா-வா", V1).text, "முருகா வா");
    assert_eq!(normalize("a-b", V1).text, "a-b");
}

#[test]
fn all_invisible_is_empty() {
    let n = normalize("\u{200B}\u{200D}", V1);
    assert_eq!(n.text, "");
    assert_eq!(n.map.to_original(0), 0);
}

#[test]
fn whitespace_only_is_empty() {
    assert_eq!(normalize(" \u{00A0}\t", V1).text, "");
}

#[test]
fn reordered_marks_share_provenance() {
    let n = normalize("x\u{315}\u{300}", V1);
    assert_eq!(n.text, "x\u{300}\u{315}");
    assert_eq!(n.map.to_original_range(1..n.text.len()), 0..5);
    assert_eq!(n.map.to_original(1), 0);
    assert_eq!(n.map.to_original(n.text.len()), 5);
}

// ---- Additional C2 cases ----

#[test]
fn long_tibetan_run_is_one_group() {
    let input = "\u{0F73}".repeat(20_000);
    let start = std::time::Instant::now();
    let n = normalize(&input, V1);
    let elapsed = start.elapsed();
    assert!(elapsed < std::time::Duration::from_secs(2), "{elapsed:?}");
    assert_eq!(n.text, input.nfc().collect::<String>());
    assert_eq!(n.map.to_original_range(0..3), 0..input.len());
    assert_eq!(
        n.map.to_original_range(n.text.len() - 3..n.text.len()),
        0..input.len()
    );
}

#[test]
fn unicode_version_matches_pinned_tables() {
    assert_eq!(tamil_core::UNICODE_VERSION, "18.0.0");
}

#[test]
fn en_and_em_dash_between_tamil_letters() {
    assert_eq!(normalize("முருகா–வா", V1).text, "முருகா வா");
    assert_eq!(normalize("முருகா—வா", V1).text, "முருகா வா");
    // A stray sign on the right is not a complete letter.
    assert_eq!(normalize("கா-\u{0BBF}", V1).text, "கா-\u{0BBF}");
    // Consonant + pulli + sign: the second sign is stray, so the left is not a letter.
    assert_eq!(normalize("க்\u{0BBE}-க", V1).text, "க்\u{0BBE}-க");
    // Pulli-ended letter, independent vowel and aytham count.
    assert_eq!(normalize("ழ்-அ", V1).text, "ழ் அ");
    assert_eq!(normalize("அ-ஃ", V1).text, "அ ஃ");
    // Space next to a dash: not a letter, the dash stays.
    assert_eq!(normalize("முருகா - வா", V1).text, "முருகா - வா");
}

#[test]
fn single_dot_kept_mixed_run_replaced() {
    assert_eq!(normalize("a.b", V1).text, "a.b");
    assert_eq!(normalize("a.…b", V1).text, "a b");
    let n = normalize("ab..", V1);
    assert_eq!(n.text, "ab");
    assert_eq!(n.map.to_original(n.text.len()), 2);
}

#[test]
fn sha_as_consonant_in_folds() {
    // ஶ + ா + ெ folds as C and is emitted as ஸ.
    assert_eq!(normalize("ஶ\u{0BBE}\u{0BC6}", V1).text, "ஸொ");
    assert_eq!(normalize("ஶ\u{0BBE}\u{0BC7}", V1).text, "ஸோ");
    assert_eq!(normalize("ஶெள", V1).text, "ஸௌ");
}

#[test]
fn fold_provenance_is_union_of_match() {
    // க ா ெ → கொ; both output scalars share [0, 9).
    let n = normalize("க\u{0BBE}\u{0BC6}", V1);
    assert_eq!(n.map.to_original(0), 0);
    assert_eq!(n.map.to_original(3), 0);
    assert_eq!(n.map.to_original(n.text.len()), 9);
    assert_eq!(n.map.to_original_range(3..6), 0..9);
}

#[test]
fn trimmed_and_removed_edges_are_excluded() {
    let s = "\u{200B}  தமிழ் \u{00A0}";
    let n = normalize(s, V1);
    assert_eq!(n.text, "தமிழ்");
    // Leading ZWSP (3 bytes) and two spaces trimmed: text starts at byte 5.
    assert_eq!(n.map.to_original(0), 5);
    assert_eq!(n.map.to_original_range(0..n.text.len()), 5..20);
}

#[test]
fn collapsed_space_maps_to_whole_run() {
    let n = normalize("a \t\u{00A0}b", V1);
    assert_eq!(n.text, "a b");
    assert_eq!(n.map.to_original_range(1..2), 1..5);
    assert_eq!(n.map.to_original(2), 5);
}

#[test]
fn out_of_range_and_inner_offsets_do_not_panic() {
    let n = normalize("தமிழ்", V1);
    let len = n.text.len();
    assert_eq!(n.map.to_original(len + 10), n.map.to_original(len));
    // Inside a scalar: the containing scalar's start.
    assert_eq!(n.map.to_original(1), 0);
    let (hi, lo) = (5, 2);
    assert_eq!(n.map.to_original_range(hi..lo), 3..3);
    assert_eq!(n.map.to_original_range(len..len + 5), 15..15);
    let e = normalize("", V1);
    assert_eq!(e.text, "");
    assert_eq!(e.map.to_original(7), 0);
    assert_eq!(e.map.to_original_range(0..3), 0..0);
}

// ---- Property: C2 map properties ----

fn tamil_mixed_string() -> impl Strategy<Value = String> {
    let ch = prop_oneof![
        proptest::char::range('\u{0B80}', '\u{0BFF}'),
        proptest::char::range('\u{0000}', '\u{007F}'),
        proptest::char::range('\u{200B}', '\u{200D}'),
        Just('\u{00A0}'),
        Just('\u{2026}'),
        Just('-'),
    ];
    proptest::collection::vec(ch, 0..=64).prop_map(|v| v.into_iter().collect())
}

const INVISIBLE: [char; 6] = [
    '\u{200B}', '\u{200C}', '\u{200D}', '\u{00AD}', '\u{FEFF}', '\u{2060}',
];
const NBSP: char = '\u{00A0}';
const SHA: char = '\u{0BB6}';

fn boundaries(s: &str) -> Vec<usize> {
    s.char_indices()
        .map(|(i, _)| i)
        .chain(std::iter::once(s.len()))
        .collect()
}

proptest! {
    #[test]
    fn map_is_monotone_and_on_char_boundaries(s in tamil_mixed_string()) {
        let n = normalize(&s, V1);
        let b = boundaries(&n.text);

        // to_original: monotone, in range, on input char boundaries.
        let mut prev = 0;
        for &p in &b {
            let o = n.map.to_original(p);
            prop_assert!(o <= s.len());
            prop_assert!(s.is_char_boundary(o));
            prop_assert!(o >= prev, "not monotone at {p}: {o} < {prev}");
            prev = o;
        }

        // to_original_range: well formed, starts where to_original starts.
        for (i, &a) in b.iter().enumerate() {
            for &e in &b[i + 1..] {
                let r = n.map.to_original_range(a..e);
                prop_assert!(r.start <= r.end);
                prop_assert!(r.end <= s.len());
                prop_assert!(s.is_char_boundary(r.start) && s.is_char_boundary(r.end));
                prop_assert_eq!(r.start, n.map.to_original(a));
            }
        }
        if !n.text.is_empty() {
            prop_assert_eq!(
                n.map.to_original_range(0..n.text.len()),
                n.map.to_original(0)..n.map.to_original(n.text.len())
            );
        } else {
            prop_assert_eq!(n.map.to_original(0), 0);
        }

        // Output shape: invisibles removed, spaces collapsed and trimmed.
        let has_invisible = n.text.chars().any(|c| INVISIBLE.contains(&c));
        prop_assert!(!has_invisible);
        prop_assert!(!n.text.starts_with(' ') && !n.text.ends_with(' '));
        prop_assert!(!n.text.contains("  "));
        let has_other_space = n.text.contains(NBSP) || n.text.contains('\t');
        prop_assert!(!has_other_space);
        let has_sha = n.text.contains(SHA);
        prop_assert!(!has_sha);
    }
}

// ---- CR-9: only the listed spaces are replaced, collapsed and trimmed ----

/// `White_Space` scalars that C2 step 6 does not list (CR-9).
const UNLISTED_WHITE_SPACE: [char; 6] = [
    '\u{000B}', '\u{000C}', '\u{0085}', '\u{1680}', '\u{2028}', '\u{2029}',
];

#[test]
fn unlisted_white_space_is_kept_at_edges_with_own_provenance() {
    for c in UNLISTED_WHITE_SPACE {
        let s = c.to_string();
        let n = normalize(&s, V1);
        assert_eq!(n.text, s, "U+{:04X} alone", c as u32);
        assert_eq!(n.map.to_original_range(0..s.len()), 0..s.len());
    }
}

#[test]
fn unlisted_white_space_is_not_collapsed() {
    for c in UNLISTED_WHITE_SPACE {
        let s = format!("{c}{c}");
        assert_eq!(normalize(&s, V1).text, s, "U+{:04X} twice", c as u32);
    }
}

#[test]
fn trim_stops_at_unlisted_white_space() {
    // Bytes: ' ' 0..1, U+2028 1..4, ' ' 4..5. Only the U+0020s are trimmed.
    let n = normalize(" \u{2028} ", V1);
    assert_eq!(n.text, "\u{2028}");
    assert_eq!(n.map.to_original_range(0..3), 1..4);
}

#[test]
fn unlisted_white_space_breaks_space_runs() {
    // Bytes: a 0..1, \t 1..2, U+2029 2..5, \n 5..6, ' ' 6..7, b 7..8.
    let n = normalize("a\t\u{2029}\n b", V1);
    assert_eq!(n.text, "a \u{2029} b");
    assert_eq!(n.map.to_original_range(1..2), 1..2);
    assert_eq!(n.map.to_original_range(2..5), 2..5);
    assert_eq!(n.map.to_original_range(5..6), 5..7);
}
