//! C9 document keys and C10 `TermStats`.
//!
//! Golden values come from `specs/contracts.md` C1, C5–C7, C9 and C10, or are
//! derived by hand from their tables and formulas; none were taken from this
//! implementation.

use tamil_search::{AnalysisError, LineKeys, RulesVersion, TermStats, line_keys, song_terms};

const V1: RulesVersion = RulesVersion::V1;

const OPENING: &str = "முத்தைத்தரு பத்தித் திருநகை";

fn stats(n: u32, terms: &[(&str, u32)]) -> Result<TermStats, AnalysisError> {
    TermStats::new(n, terms.iter().map(|&(t, df)| (t.to_owned(), df)).collect())
}

// ---------------------------------------------------------------------------
// line_keys (C9)
// ---------------------------------------------------------------------------

#[test]
fn opening_line_keys() {
    // C5, C6 and C7 golden rows for the opening line.
    assert_eq!(
        line_keys(OPENING, V1),
        Ok(LineKeys {
            normalized: OPENING.to_owned(),
            compact_ascii: "muttYttarupattittirunakY".to_owned(),
            roman_key: "muththaiththaru paththith thirunagai".to_owned(),
            roman_skeleton: "mutaitarupatitirunakai".to_owned(),
        })
    );
}

#[test]
fn mixed_line_keys() {
    // C5 and C6 golden row `முருகன் temple 12`; the skeleton is C7 applied by
    // hand to `murugan temple`: delete the space, g→k.
    assert_eq!(
        line_keys("முருகன் temple 12", V1),
        Ok(LineKeys {
            normalized: "முருகன் temple 12".to_owned(),
            compact_ascii: "murukaQ".to_owned(),
            roman_key: "murugan temple".to_owned(),
            roman_skeleton: "murukantemple".to_owned(),
        })
    );
}

#[test]
fn line_keys_are_computed_from_the_normalized_line() {
    // C2: the decomposed o sign composes and the ZWJ is removed.
    let k = line_keys("க\u{0BC6}\u{200D}\u{0BBE}", V1).unwrap();
    assert_eq!(k.normalized, "கொ");
    assert_eq!(k.compact_ascii, "ko");
    assert_eq!(k.roman_key, "ko");
    assert_eq!(k.roman_skeleton, "ko");
}

#[test]
fn empty_line_has_empty_keys() {
    assert_eq!(
        line_keys("", V1),
        Ok(LineKeys {
            normalized: String::new(),
            compact_ascii: String::new(),
            roman_key: String::new(),
            roman_skeleton: String::new(),
        })
    );
}

#[test]
fn line_of_4096_bytes_is_accepted() {
    let line = "a".repeat(4096);
    let k = line_keys(&line, V1).unwrap();
    assert_eq!(k.roman_skeleton, "a");
}

#[test]
fn line_over_4096_bytes_is_input_too_large() {
    let line = "a".repeat(4097);
    assert_eq!(
        line_keys(&line, V1),
        Err(AnalysisError::InputTooLarge { bytes: 4097 })
    );
    // 1366 Tamil letters of 3 bytes each: 4098 bytes.
    let tamil = "த".repeat(1366);
    assert_eq!(
        line_keys(&tamil, V1),
        Err(AnalysisError::InputTooLarge { bytes: 4098 })
    );
}

#[test]
fn line_limit_counts_original_bytes_not_normalized() {
    // 683 × (த + ZWJ) is 4098 original bytes; normalization removes every
    // ZWJ and leaves 2049 bytes. The limit applies to the input (C1).
    let line = "த\u{200D}".repeat(683);
    assert_eq!(line.len(), 4098);
    assert_eq!(
        line_keys(&line, V1),
        Err(AnalysisError::InputTooLarge { bytes: 4098 })
    );
}

// ---------------------------------------------------------------------------
// song_terms (C9)
// ---------------------------------------------------------------------------

#[test]
fn song_terms_dedup_sorted_skip_over_512_bytes() {
    let long_kept = "க".repeat(170); // 510 bytes: kept
    let long_dropped = "க".repeat(171); // 513 bytes: over 512, left out
    let line3 = format!("{long_dropped} {long_kept}");
    let lines = ["வா முருகா temple 12", "முருகா வா முருகா", line3.as_str()];
    let got = song_terms(&lines, V1).unwrap();
    // Sorted by scalar order: க U+0B95 < ம U+0BAE < வ U+0BB5. Latin and
    // digits are not Tamil tokens.
    assert_eq!(got, vec![long_kept, "முருகா".to_owned(), "வா".to_owned()]);
}

#[test]
fn song_terms_are_normalized() {
    // C2: ஶ folds to ஸ, the decomposed o sign composes, the ZWJ goes.
    let got = song_terms(&["ஶ்ரீ க\u{0BC6}\u{0BBE} த\u{200D}மிழ்"], V1).unwrap();
    assert_eq!(got, vec!["கொ", "தமிழ்", "ஸ்ரீ"]);
}

#[test]
fn song_term_cutoff_applies_to_normalized_token() {
    // 170 × (க + ZWJ) is one token of 1020 original bytes that normalizes
    // to 510 bytes, so it is kept.
    let line = "க\u{200D}".repeat(170);
    assert_eq!(song_terms(&[&line], V1).unwrap(), vec!["க".repeat(170)]);
}

#[test]
fn song_terms_keep_stray_mark_only_tamil_token() {
    // C9 takes every Tamil token; C8's searchability filter does not apply.
    let got = song_terms(&["\u{0BBF} முருகா"], V1).unwrap();
    assert_eq!(got, vec!["முருகா", "\u{0BBF}"]);
}

#[test]
fn song_terms_of_no_lines_is_empty() {
    assert_eq!(song_terms(&[], V1), Ok(Vec::<String>::new()));
}

#[test]
fn song_of_65536_bytes_is_accepted() {
    let line = "a".repeat(4096);
    let lines: Vec<&str> = std::iter::repeat_n(line.as_str(), 16).collect();
    assert_eq!(song_terms(&lines, V1), Ok(Vec::<String>::new()));
}

#[test]
fn song_over_65536_bytes_is_input_too_large() {
    let line = "a".repeat(4096);
    let mut lines: Vec<&str> = std::iter::repeat_n(line.as_str(), 16).collect();
    lines.push("அ");
    assert_eq!(
        song_terms(&lines, V1),
        Err(AnalysisError::InputTooLarge { bytes: 65539 })
    );
}

#[test]
fn song_of_65537_bytes_is_input_too_large() {
    // Exactly one byte over the C1 limit.
    let line = "a".repeat(4096);
    let mut lines: Vec<&str> = std::iter::repeat_n(line.as_str(), 16).collect();
    lines.push("a");
    assert_eq!(
        song_terms(&lines, V1),
        Err(AnalysisError::InputTooLarge { bytes: 65537 })
    );
}

#[test]
fn song_limit_counts_original_bytes_not_normalized() {
    // 16 lines of 682 × (த + ZWJ) = 4092 bytes each, 65472 in all, plus one
    // of 66 bytes: 65538 original bytes. Normalized, it is about half.
    let line = "த\u{200D}".repeat(682);
    let tail = "த\u{200D}".repeat(11);
    let mut lines: Vec<&str> = std::iter::repeat_n(line.as_str(), 16).collect();
    lines.push(&tail);
    assert_eq!(
        song_terms(&lines, V1),
        Err(AnalysisError::InputTooLarge { bytes: 65538 })
    );
}

// ---------------------------------------------------------------------------
// TermStats (C10)
// ---------------------------------------------------------------------------

#[test]
fn idf_bp_formula() {
    // N = 5. பெருமாளே → perumaale → perumale; முருகா → murugaa → muruka.
    let s = stats(5, &[("பெருமாளே", 5), ("முருகா", 1)]).unwrap();
    assert_eq!(s.song_count(), 5);
    assert_eq!(s.idf_bp("perumale"), 0); // 10000 * 0 / 5
    assert_eq!(s.idf_bp("muruka"), 8000); // 10000 * 4 / 5
}

#[test]
fn idf_bp_truncates_toward_zero() {
    // 10000 * (6 - 1) / 6 = 8333.33 → 8333.
    let s = stats(6, &[("முருகா", 1)]).unwrap();
    assert_eq!(s.idf_bp("muruka"), 8333);
}

#[test]
fn unknown_skeleton_idf_is_10000() {
    let s = stats(5, &[("முருகா", 1)]).unwrap();
    assert_eq!(s.idf_bp("tamil"), 10000);
    assert_eq!(s.idf_bp(""), 10000);
    assert!(!s.df_ratio_ubiquitous("tamil"));
}

#[test]
fn empty_stats_idf_is_10000() {
    let e = TermStats::empty();
    assert_eq!(e.song_count(), 0);
    assert_eq!(e.idf_bp("muruka"), 10000);
    assert!(!e.df_ratio_ubiquitous("muruka"));
    let n0 = stats(0, &[]).unwrap();
    assert_eq!(n0.song_count(), 0);
    assert_eq!(n0.idf_bp("muruka"), 10000);
    assert!(!n0.df_ratio_ubiquitous("muruka"));
}

#[test]
fn df_above_n_is_stats_invalid() {
    assert_eq!(stats(5, &[("முருகா", 6)]), Err(AnalysisError::StatsInvalid));
    // N = 0 admits no term at all: any valid df exceeds it.
    assert_eq!(stats(0, &[("முருகா", 1)]), Err(AnalysisError::StatsInvalid));
    assert!(stats(5, &[("முருகா", 5)]).is_ok());
}

#[test]
fn zero_df_is_stats_invalid() {
    assert_eq!(
        stats(5, &[("முருகா", 1), ("வா", 0)]),
        Err(AnalysisError::StatsInvalid)
    );
}

#[test]
fn ubiquitous_boundary() {
    // 5 * df > N with N = 25: df 5 gives 25 > 25 (false), df 6 gives 30 > 25.
    let s = stats(25, &[("முருகா", 5), ("பெருமாளே", 6)]).unwrap();
    assert!(!s.df_ratio_ubiquitous("muruka"));
    assert!(s.df_ratio_ubiquitous("perumale"));
}

#[test]
fn ubiquitous_needs_five_songs() {
    // CR-17. 4 of 5 songs is 80%, but 4 songs are too few to call a term common.
    let s = stats(5, &[("முருகா", 4), ("பெருமாளே", 5)]).unwrap();
    assert!(!s.df_ratio_ubiquitous("muruka"));
    assert_eq!(s.idf_bp("muruka"), 2000);
    assert!(s.df_ratio_ubiquitous("perumale"));
}

#[test]
fn fewer_than_five_songs_have_no_weights() {
    // CR-17. As with N = 0: a term in the only song would otherwise weigh nothing.
    for n in 1..5 {
        let s = stats(n, &[("முருகா", 1), ("பெருமாளே", n)]).unwrap();
        for skeleton in ["muruka", "perumale", "tamil"] {
            assert_eq!(s.idf_bp(skeleton), 10000, "N = {n}");
            assert!(!s.df_ratio_ubiquitous(skeleton), "N = {n}");
        }
        assert_eq!(s.song_count(), n);
    }
}

#[test]
fn idf_lookup_by_skeleton_takes_max_df() {
    // பள்ளி and பல்லி both romanize to palli and skeletonize to pali (C6, C7).
    let s = stats(10, &[("பள்ளி", 6), ("பல்லி", 1)]).unwrap();
    assert_eq!(s.idf_bp("pali"), 4000); // 10000 * (10 - 6) / 10
    let r = stats(10, &[("பல்லி", 1), ("பள்ளி", 6)]).unwrap();
    assert_eq!(r.idf_bp("pali"), 4000);
    // The ubiquity test uses the same max df: 5 * 6 > 10.
    assert!(s.df_ratio_ubiquitous("pali"));
}

#[test]
fn stats_terms_are_normalized_before_skeleton() {
    // C10: `new` normalizes each term (C2). ஶ்ரீ folds to ஸ்ரீ → sri → sri.
    let s = stats(8, &[("ஶ்ரீ", 4)]).unwrap();
    assert_eq!(s.idf_bp("sri"), 5000);
}

#[test]
fn idf_bp_takes_skeleton_verbatim() {
    // The argument is already a skeleton; it is not re-keyed.
    let s = stats(5, &[("பள்ளி", 3)]).unwrap();
    assert_eq!(s.idf_bp("palli"), 10000);
    assert_eq!(s.idf_bp("பள்ளி"), 10000);
}

#[test]
fn large_counts_do_not_overflow() {
    let s = stats(u32::MAX, &[("முருகா", 1), ("பெருமாளே", u32::MAX)]).unwrap();
    assert_eq!(s.idf_bp("muruka"), 9999);
    assert_eq!(s.idf_bp("perumale"), 0);
    assert!(s.df_ratio_ubiquitous("perumale"));
    assert!(!s.df_ratio_ubiquitous("muruka"));
}

// ---------------------------------------------------------------------------
// No panics on any &str (C12)
// ---------------------------------------------------------------------------

mod no_panic {
    use proptest::prelude::*;

    use super::{TermStats, V1, line_keys, song_terms};

    /// Strings weighted toward Tamil, joiners, spaces and Latin.
    fn text() -> impl Strategy<Value = String> {
        prop::collection::vec(
            prop_oneof![
                3 => prop::char::range('\u{0B80}', '\u{0BFF}'),
                1 => prop::sample::select(vec![' ', '\u{200D}', '\u{200C}', '\u{00A0}', '-', '.']),
                1 => prop::char::range('a', 'z'),
                1 => any::<char>(),
            ],
            0..64,
        )
        .prop_map(|v| v.into_iter().collect())
    }

    proptest! {
        #[test]
        fn line_keys_never_panics(s in text()) {
            let k = line_keys(&s, V1).unwrap();
            prop_assert!(k.roman_skeleton.bytes().all(|b| b.is_ascii_lowercase()));
            prop_assert!(k.compact_ascii.bytes().all(|b| b.is_ascii_alphabetic()));
        }

        #[test]
        fn song_terms_never_panics(lines in prop::collection::vec(text(), 0..8)) {
            let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
            let terms = song_terms(&refs, V1).unwrap();
            prop_assert!(terms.windows(2).all(|w| w[0] < w[1]));
            prop_assert!(terms.iter().all(|t| !t.is_empty() && t.len() <= 512));
        }

        #[test]
        fn term_stats_never_panics(
            n in 0u32..8,
            terms in prop::collection::vec((text(), 0u32..10), 0..6),
            probe in text(),
        ) {
            if let Ok(s) = TermStats::new(n, terms) {
                prop_assert!(s.idf_bp(&probe) <= 10000);
                let _ = s.df_ratio_ubiquitous(&probe);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Native JSON (C10 TermStats, C18 Candidate.keys)
// ---------------------------------------------------------------------------

mod native_json {
    use tamil_search::{LineKeys, TermStats, roman_key, roman_skeleton};

    fn skel(term: &str) -> String {
        roman_skeleton(&roman_key(term))
    }

    /// The C18 example, read and written back exactly.
    #[test]
    fn term_stats_c18_example_round_trips() {
        let json = r#"{"song_count":5,"terms":[["பெருமாளே",5],["பள்ளி",1]]}"#;
        let stats: TermStats = serde_json::from_str(json).unwrap();
        assert_eq!(stats.song_count(), 5);
        assert_eq!(stats.idf_bp(&skel("பெருமாளே")), 0);
        assert_eq!(stats.idf_bp("pali"), 8000);
        assert_eq!(serde_json::to_string(&stats).unwrap(), json);
    }

    /// Terms that share a skeleton are all kept in the JSON; lookup takes
    /// the largest df (C10).
    #[test]
    fn term_stats_json_keeps_skeleton_collisions() {
        let json = r#"{"song_count":5,"terms":[["பள்ளி",3],["பல்லி",1]]}"#;
        let stats: TermStats = serde_json::from_str(json).unwrap();
        assert_eq!(stats.idf_bp("pali"), 4000);
        assert_eq!(serde_json::to_string(&stats).unwrap(), json);
    }

    #[test]
    fn empty_term_stats_json() {
        assert_eq!(
            serde_json::to_string(&TermStats::empty()).unwrap(),
            r#"{"song_count":0,"terms":[]}"#
        );
        let stats: TermStats = serde_json::from_str(r#"{"song_count":0,"terms":[]}"#).unwrap();
        assert_eq!(stats, TermStats::empty());
    }

    /// Deserialization validates through `TermStats::new`.
    #[test]
    fn term_stats_json_rejects_invalid() {
        for json in [
            r#"{"song_count":5,"terms":[["பள்ளி",0]]}"#,
            r#"{"song_count":5,"terms":[["பள்ளி",6]]}"#,
            r#"{"song_count":5,"terms":[],"extra":1}"#,
            r#"{"terms":[]}"#,
            r#"[5,[]]"#,
        ] {
            assert!(serde_json::from_str::<TermStats>(json).is_err(), "{json}");
        }
    }

    #[test]
    fn line_keys_json_has_four_fields() {
        let keys = LineKeys {
            normalized: "பள்ளி".into(),
            compact_ascii: "paLLi".into(),
            roman_key: "palli".into(),
            roman_skeleton: "pali".into(),
        };
        let json = r#"{"normalized":"பள்ளி","compact_ascii":"paLLi","roman_key":"palli","roman_skeleton":"pali"}"#;
        assert_eq!(serde_json::to_string(&keys).unwrap(), json);
        assert_eq!(serde_json::from_str::<LineKeys>(json).unwrap(), keys);
        assert!(serde_json::from_str::<LineKeys>(r#"{"normalized":"x"}"#).is_err());
    }
}
