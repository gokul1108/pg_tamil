//! C6 `roman_key`, version 1.
//!
//! Golden values come from `specs/contracts.md` C6/C7 (as clarified by CR-9)
//! or are derived by hand from the C6 tables; none were taken from this
//! implementation. `fixtures/keys/v1.jsonl` is checked as an independent
//! cross-check.

use std::ops::Range;

use tamil_search::{roman_key, roman_key_indexed, roman_skeleton, roman_skeleton_indexed};

fn check(input: &str, want: &str) {
    assert_eq!(roman_key(input), want, "input {input:?}");
    assert_eq!(roman_key_indexed(input).0, want, "indexed, input {input:?}");
}

// ---------------------------------------------------------------------------
// C6 golden table
// ---------------------------------------------------------------------------

const C6_GOLDEN: &[(&str, &str)] = &[
    (
        "முத்தைத்தரு பத்தித் திருநகை",
        "muththaiththaru paththith thirunagai",
    ),
    ("அத்திக்கிறை", "aththikkirai"),
    ("பள்ளி", "palli"),
    ("பல்லி", "palli"),
    ("தமிழ்", "thamizh"),
    ("என்று", "endru"),
    ("வெற்றி", "vetri"),
    ("மஞ்சள்", "manjal"),
    ("வந்த", "vandha"),
    ("அம்பு", "ambu"),
    ("சங்கம்", "sangam"),
    ("பச்சை", "pachchai"),
    ("பட்டம்", "pattam"),
    ("முருகன்", "murugan"),
    ("பெருமாளே", "perumaale"),
    ("ஸ்ரீமுருகா", "srimurugaa"),
    ("முருகன் temple 12", "murugan temple"),
];

#[test]
fn c6_golden_rows() {
    for (input, want) in C6_GOLDEN {
        check(input, want);
    }
}

// ---------------------------------------------------------------------------
// Context rows: one positive and one negative case each.
// ---------------------------------------------------------------------------

/// Row 1: க, either half of a geminate → `k`. Row 3 can never match a
/// geminate half (the first carries pulli, the second follows a pulli), so
/// precedence is shown against row 2: in `அங்க்க` the first க் follows ங்.
#[test]
fn context_1_ka() {
    check("அக்கா", "akkaa");
    // Precedence: row 1 beats row 2 (which would give `g`).
    check("அங்க்க", "ankka");
    // Negative: a single intervocalic க is not a geminate; row 3 gives `g`.
    check("அகா", "agaa");
}

/// Row 2: க after ங் → `g`.
#[test]
fn context_2_ka() {
    check("சங்கம்", "sangam");
    // Negative: after a different pulli consonant, no row matches.
    check("சந்கம்", "sankam");
}

/// Row 3: க preceded by a vowel and not carrying pulli → `g`.
#[test]
fn context_3_ka() {
    check("முருகன்", "murugan");
    check("ஆகு", "aagu");
    // Negative: preceded by a vowel but carrying pulli.
    check("பக்தி", "pakthi");
    // Negative: token-initial, nothing precedes it.
    check("கல்", "kal");
}

/// Row 4: ச, either half of a geminate → `ch`.
#[test]
fn context_4_ca() {
    check("பச்சை", "pachchai");
    // Negative: a single ச is the base `s`.
    check("பசை", "pasai");
}

/// Row 5: ச after ஞ் → `j`.
#[test]
fn context_5_ca() {
    check("மஞ்சள்", "manjal");
    // Negative: after ன், the base `s`.
    check("மன்சள்", "mansal");
}

/// Row 6: ட, either half of a geminate → `t`.
#[test]
fn context_6_tta() {
    check("பட்டம்", "pattam");
    // Negative: a single ட falls to row 7.
    check("படம்", "padam");
}

/// Row 7: ட otherwise → `d`.
#[test]
fn context_7_tta() {
    check("படம்", "padam");
    check("டமாரம்", "damaaram");
    // Negative: a geminate matches row 6 first.
    check("பட்டு", "pattu");
}

/// Row 8: த after ந் → `dh`.
#[test]
fn context_8_ta() {
    check("வந்த", "vandha");
    // Negative: after ன், the base `th`.
    check("வன்த", "vantha");
}

/// Row 9: ப after ம் → `b`.
#[test]
fn context_9_pa() {
    check("அம்பு", "ambu");
    // Negative: a geminate ப has no row; the base `p`.
    check("அப்பு", "appu");
}

/// Row 10: ற, first half of a geminate → `t`.
#[test]
fn context_10_rra() {
    check("வெற்றி", "vetri");
    // Negative: ற் before a different consonant is the base `r`.
    check("கற்க", "karka");
}

/// Row 11: ற, second half of a geminate → `r`.
#[test]
fn context_11_rra() {
    check("பற்று", "patru");
    // Negative: a single ற, not preceded by ற், is the base `r`.
    check("அறை", "arai");
}

/// Row 12: ற after ன் → `dr`.
#[test]
fn context_12_rra() {
    check("என்று", "endru");
    // Negative: after ண், the base `r`.
    check("எண்று", "enru");
}

/// Row 13: ங் before க → `n`.
#[test]
fn context_13_nga() {
    check("சங்கம்", "sangam");
    // Negative: ங் before ங is the base `ng`.
    check("இங்ஙனம்", "ingnganam");
    // Negative: ங without pulli before க is the base `ng`.
    check("ஙக", "ngaga");
}

/// Row 14: ஞ் before ச → `n`.
#[test]
fn context_14_nya() {
    check("மஞ்சள்", "manjal");
    // Negative: ஞ் before ஞ is the base `nj`.
    check("மெய்ஞ்ஞானம்", "meynjnjaanam");
}

/// Rows are evaluated top to bottom: row 10 beats rows 11 and 12.
#[test]
fn first_matching_row_wins() {
    // ற் ற: the first half is row 10 (`t`) and the second is row 11 (`r`).
    check("ற்ற", "tra");
    // ன் ற் ற: the middle ற் is preceded by ன் (row 12) but is the first half
    // of a geminate (row 10), so row 10 wins.
    check("ன்ற்ற", "ntra");
}

// ---------------------------------------------------------------------------
// Tokens, scripts and stray marks
// ---------------------------------------------------------------------------

#[test]
fn latin_tokens_lowercased_and_kept() {
    check("முருகன் Temple", "murugan temple");
}

#[test]
fn unsearchable_latin_token_kept() {
    check("é test", "é test");
    assert_eq!(roman_skeleton(&roman_key("é test")), "test");
}

#[test]
fn tamil_and_latin_adjacent_are_separate_tokens() {
    check("முருகன்Temple", "murugan temple");
}

#[test]
fn other_scripts_are_discarded() {
    check("12 ௧௨ ௐ !", "");
    check("அ 12 ப", "a pa");
}

#[test]
fn empty_transliteration_omitted() {
    // A Tamil token made only of stray marks adds nothing, not even a space.
    check("\u{0BC1}", "");
    check("\u{0BC1}\u{0BBF}", "");
    check("abc \u{0BC1} def", "abc def");
    check("\u{0BC1} abc", "abc");
    check("abc \u{0BC1}", "abc");
    check("", "");
}

#[test]
fn context_does_not_cross_tokens() {
    // ங் is last in its token (no row 13), and க is token-initial (no row 2).
    check("அங் கம்", "ang kam");
}

/// CR-9: a stray mark between two letters blocks rows that need a letter there.
#[test]
fn stray_mark_blocks_context() {
    // ங் ு க: no row 13 for ங், no row 2 for க.
    check("சங்\u{0BC1}கம்", "sangkam");
    // அ ி க: க is not preceded by a vowel.
    check("அ\u{0BBF}க", "aka");
    // க் ி க: not a geminate.
    check("க்\u{0BBF}க", "kka");
}

#[test]
fn sri_initial_is_consumed_and_restarts_context() {
    check("ஸ்ரீமுருகா", "srimurugaa");
    // After `sri`, க is token-initial: not preceded by a vowel.
    check("ஸ்ரீகா", "srikaa");
    check("ஸ்ரீ", "sri");
}

#[test]
fn sri_non_initial_expands() {
    check("திருஸ்ரீ", "thirusree");
    // CR-9: a stray mark before it makes it non-initial.
    check("\u{0BBF}ஸ்ரீ", "sree");
    check("ஸ்ரீ\u{0BBF}", "sri");
    // Only the first of two consecutive ஸ்ரீ is initial.
    check("ஸ்ரீஸ்ரீ", "srisree");
}

#[test]
fn ksha_conjunct_expands() {
    check("க்ஷேத்ரம்", "kshethram");
    check("க்ஷ", "ksha");
    check("க்ஷ்", "ksh");
    // Expanded க் is preceded by a vowel but carries pulli (row 3 fails).
    check("அக்ஷ", "aksha");
    // Expanded க் after ங் (row 2).
    check("அங்க்ஷ", "angsha");
}

#[test]
fn aytham_and_vowels() {
    check("அஃது", "ahthu");
    check("அஆஇஈஉஊஎஏஐஒஓஔ", "aaaieeuooeeaiooau");
    // ஃ is not a vowel, so the next க is not preceded by one.
    check("அஃக", "ahka");
}

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

fn prov(units: &[Option<usize>], counts: &[usize]) -> Vec<Option<usize>> {
    units
        .iter()
        .zip(counts)
        .flat_map(|(u, n)| std::iter::repeat_n(*u, *n))
        .collect()
}

#[test]
fn indexed_provenance_points_to_units() {
    // தமிழ்: units த=0 மி=1 ழ்=2 → th a | m i | zh.
    let (s, p) = roman_key_indexed("தமிழ்");
    assert_eq!(s, "thamizh");
    assert_eq!(p, prov(&[Some(0), Some(1), Some(2)], &[3, 2, 2]));

    // முருகன் Temple: units மு=0 ரு=1 க=2 ன்=3 ' '=4 T=5 e=6 m=7 p=8 l=9 e=10.
    let (s, p) = roman_key_indexed("முருகன் Temple");
    assert_eq!(s, "murugan temple");
    let mut want = prov(
        &[Some(0), Some(1), Some(2), Some(3), None],
        &[2, 2, 2, 1, 1],
    );
    want.extend((5..=10).map(Some));
    assert_eq!(p, want);

    // `sri` takes the ஸ்ரீ unit on all three bytes.
    let (s, p) = roman_key_indexed("ஸ்ரீமுருகா");
    assert_eq!(s, "srimurugaa");
    assert_eq!(
        p,
        prov(&[Some(0), Some(1), Some(2), Some(3)], &[3, 2, 2, 3])
    );

    // A non-initial ஸ்ரீ expands; both halves keep its unit.
    let (s, p) = roman_key_indexed("திருஸ்ரீ");
    assert_eq!(s, "thirusree");
    assert_eq!(p, prov(&[Some(0), Some(1), Some(2)], &[3, 2, 4]));

    // க்ஷ expands; both halves keep its unit.
    let (s, p) = roman_key_indexed("க்ஷேத்ரம்");
    assert_eq!(s, "kshethram");
    assert_eq!(
        p,
        prov(&[Some(0), Some(1), Some(2), Some(3)], &[4, 2, 2, 1])
    );

    // A stray mark is unit 1 and emits nothing.
    let (s, p) = roman_key_indexed("அ\u{0BBF}க");
    assert_eq!(s, "aka");
    assert_eq!(p, prov(&[Some(0), Some(2)], &[1, 2]));

    // A multi-byte Latin character: both bytes of `é` take its unit.
    let (s, p) = roman_key_indexed("\u{C9} x");
    assert_eq!(s, "é x");
    assert_eq!(p, vec![Some(0), Some(0), None, Some(2)]);

    // Adjacent Tamil and Latin: the joining space is `None`.
    let (s, p) = roman_key_indexed("அa");
    assert_eq!(s, "a a");
    assert_eq!(p, vec![Some(0), None, Some(1)]);

    // Empty-output tokens add no `None`.
    let (s, p) = roman_key_indexed("\u{0BC1} ab");
    assert_eq!(s, "ab");
    assert_eq!(p, vec![Some(2), Some(3)]);
}

#[test]
fn indexed_provenance_has_one_entry_per_byte() {
    for (input, _) in C6_GOLDEN {
        let (s, p) = roman_key_indexed(input);
        assert_eq!(s.len(), p.len(), "input {input:?}");
        for (i, b) in s.bytes().enumerate() {
            assert_eq!(b == b' ', p[i].is_none(), "input {input:?} byte {i}");
        }
    }
}

// ---------------------------------------------------------------------------
// Chain into C7 `roman_skeleton_indexed`
// ---------------------------------------------------------------------------

fn chain(input: &str) -> (String, Vec<Range<usize>>) {
    let (roman, prov) = roman_key_indexed(input);
    roman_skeleton_indexed(&roman, &prov)
}

#[test]
fn chain_feeds_roman_skeleton_indexed() {
    // C6 rows whose roman_key also appears in the C7 table.
    let rows: &[(&str, &str)] = &[
        ("முத்தைத்தரு பத்தித் திருநகை", "mutaitarupatitirunakai"),
        ("அத்திக்கிறை", "atikirai"),
        ("பள்ளி", "pali"),
        ("தமிழ்", "tamil"),
        ("என்று", "enru"),
    ];
    for (input, want) in rows {
        assert_eq!(chain(input).0, *want, "input {input:?}");
    }

    // Every C6 golden: the chained string equals the plain skeleton, and every
    // output character has a non-empty range of real units.
    for (input, _) in C6_GOLDEN {
        let unit_count = tamil_core::letters(input).0.len();
        let (s, ranges) = chain(input);
        assert_eq!(s, roman_skeleton(&roman_key(input)), "input {input:?}");
        assert_eq!(s.len(), ranges.len(), "input {input:?}");
        for r in &ranges {
            assert!(r.start < r.end && r.end <= unit_count, "{input:?}: {r:?}");
        }
    }

    // தமிழ் → tamil: t ← த, a ← த, m ← மி, i ← மி, l ← ழ்.
    assert_eq!(chain("தமிழ்").1, vec![0..1, 0..1, 1..2, 1..2, 2..3]);
    // முருகன் temple 12 → murukantemple: the joining space contributes nothing.
    let (s, r) = chain("முருகன் temple 12");
    assert_eq!(s, "murukantemple");
    assert_eq!(r[6], 3..4); // n ← ன்
    assert_eq!(r[7], 5..6); // t ← t
}

// ---------------------------------------------------------------------------
// Cross-check against fixtures/keys/v1.jsonl (C17)
// ---------------------------------------------------------------------------

fn field<'a>(case: &'a serde_json::Value, name: &str) -> Option<&'a str> {
    case.get(name).and_then(serde_json::Value::as_str)
}

#[test]
fn fixtures_keys_v1_roman_key_and_skeleton() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/keys/v1.jsonl");
    let text = std::fs::read_to_string(path).expect("read fixtures/keys/v1.jsonl");
    let mut checked = 0;
    let mut failures = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let case: serde_json::Value = serde_json::from_str(line).expect("valid JSON line");
        let id = field(&case, "id").expect("id");
        let normalized = field(&case, "normalized").expect("normalized");
        if let Some(want) = field(&case, "roman_key") {
            let got = roman_key(normalized);
            if got != want {
                failures.push(format!("{id}: roman_key {got:?} != {want:?}"));
            }
            checked += 1;
        }
        if let Some(want) = field(&case, "roman_skeleton") {
            let (got, ranges) = chain(normalized);
            if got != want {
                failures.push(format!("{id}: chained roman_skeleton {got:?} != {want:?}"));
            }
            if ranges.iter().any(|r| r.is_empty()) {
                failures.push(format!("{id}: empty provenance range in {ranges:?}"));
            }
            checked += 1;
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    assert_eq!(checked, 220, "every fixture case has both fields");
}

// ---------------------------------------------------------------------------
// No panics (C12) and provenance shape, for any input
// ---------------------------------------------------------------------------

proptest::proptest! {
    #[test]
    fn any_input_has_one_provenance_entry_per_byte(
        s in "[\u{0B80}-\u{0BFF}a-zA-Z\u{00C0}-\u{024F} 0-9.\u{0300}]{0,24}|\\PC{0,24}"
    ) {
        let unit_count = tamil_core::letters(&s).0.len();
        let (roman, prov) = roman_key_indexed(&s);
        proptest::prop_assert_eq!(&roman, &roman_key(&s));
        proptest::prop_assert_eq!(roman.len(), prov.len());
        proptest::prop_assert!(!roman.starts_with(' ') && !roman.ends_with(' ') && !roman.contains("  "));
        for (b, p) in roman.bytes().zip(&prov) {
            match p {
                None => proptest::prop_assert_eq!(b, b' '),
                Some(u) => proptest::prop_assert!(*u < unit_count),
            }
        }
        let (_, ranges) = roman_skeleton_indexed(&roman, &prov);
        proptest::prop_assert!(ranges.iter().all(|r| r.start < r.end && r.end <= unit_count));
    }
}
