//! T1.2: Tamil letter segmentation (C3) and unit scripts (C4).

use serde::Deserialize;
use tamil_core::{
    Diagnostic, RulesVersion, Script, Unit, UnitKind, letters, normalize, tamil_letters,
    tamil_letters_only,
};

#[test]
fn tamil_is_three_letters() {
    assert_eq!(tamil_letters("தமிழ்"), ["த", "மி", "ழ்"]);
}

#[test]
fn ksha_is_one_letter() {
    assert_eq!(tamil_letters("க்ஷேத்ரம்"), ["க்ஷே", "த்", "ர", "ம்"]);
}

#[test]
fn ksha_takes_at_most_one_sign() {
    let (u, d) = letters("க்ஷேே");
    assert_eq!(u.len(), 2);
    assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 12 }]);
}

#[test]
fn sri_is_one_letter() {
    assert_eq!(tamil_letters("ஸ்ரீமுருகா"), ["ஸ்ரீ", "மு", "ரு", "கா"]);
}

#[test]
fn sri_followed_by_sign_is_stray() {
    let (_, d) = letters("ஸ்ரீி");
    assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 12 }]);
}

#[test]
fn aytham_is_a_letter() {
    assert_eq!(tamil_letters("அஃது"), ["அ", "ஃ", "து"]);
}

#[test]
fn stray_sign_reports_diagnostic() {
    let (u, d) = letters("\u{0BBF}க");
    assert_eq!(d, [Diagnostic::StrayMark { byte_offset: 0 }]);
    assert_eq!(u.len(), 2);
}

#[test]
fn standalone_au_length_mark_is_stray() {
    let (_, d) = letters("\u{0BD7}");
    assert_eq!(d.len(), 1);
}

#[test]
fn om_is_other() {
    let (u, _) = letters("ௐ");
    assert_eq!(u[0].kind, UnitKind::Other);
    assert_eq!(u[0].script, Script::Other);
}

#[test]
fn tamil_digit_is_other_unit() {
    let (u, _) = letters("௧");
    assert_eq!(u[0].script, Script::TamilDigit);
}

#[test]
fn letters_only_concatenates() {
    assert_eq!(tamil_letters_only("முருகன் temple 12"), "முருகன்");
}

#[test]
fn segmentation_preserves_input_while_letters_only_normalizes() {
    assert_eq!(tamil_letters("கெள"), ["கெ", "ள"]);
    assert_eq!(tamil_letters_only("கெள"), "கௌ");
    assert_eq!(tamil_letters_only("ஶ்\u{200D}ரீ"), "ஸ்ரீ");
}

#[test]
fn au_length_mark_after_fold_is_stray_in_normalized_bytes() {
    let n = normalize("கெள\u{0BD7}", RulesVersion::V1);
    assert_eq!(n.text, "கௌ\u{0BD7}");
    let (units, diagnostics) = letters(&n.text);
    assert_eq!(
        units,
        [
            Unit {
                range: 0..6,
                kind: UnitKind::Letter,
                script: Script::Tamil
            },
            Unit {
                range: 6..9,
                kind: UnitKind::Other,
                script: Script::Tamil
            },
        ]
    );
    assert_eq!(diagnostics, [Diagnostic::StrayMark { byte_offset: 6 }]);
    assert_eq!(tamil_letters_only("கெள\u{0BD7}"), "கௌ");
}

#[test]
fn other_units_are_single_scalars_with_c4_scripts() {
    for (text, script) in [
        ("௦௧௰௱௲", Script::TamilDigit),
        ("AzÀéÿ\u{024F}", Script::Latin),
        ("1٢३𝟜", Script::Digit),
        (" \t\u{2028}", Script::Space),
        ("௳௺×÷_…$🙂", Script::Punct),
        ("ௐΩ²\u{0300}\u{11FC0}", Script::Other),
    ] {
        let (units, diagnostics) = letters(text);
        assert!(diagnostics.is_empty());
        assert_eq!(units.len(), text.chars().count());
        for (unit, (start, c)) in units.iter().zip(text.char_indices()) {
            assert_eq!(unit.range, start..start + c.len_utf8());
            assert_eq!(unit.kind, UnitKind::Other, "{c}");
            assert_eq!(unit.script, script, "{c}");
        }
    }
}

#[test]
fn letters_match_c17_fixtures() {
    #[derive(Deserialize)]
    struct Case {
        id: String,
        input: String,
        letters: Vec<String>,
        diagnostics: Vec<ExpectedDiagnostic>,
    }

    #[derive(Deserialize)]
    #[serde(tag = "kind", rename_all = "snake_case")]
    enum ExpectedDiagnostic {
        StrayMark { byte_offset: usize },
    }

    for line in include_str!("../../../fixtures/unicode/letters.jsonl").lines() {
        let case: Case = serde_json::from_str(line).unwrap();
        let (units, diagnostics) = letters(&case.input);
        let expected: Vec<_> = case
            .diagnostics
            .into_iter()
            .map(|d| match d {
                ExpectedDiagnostic::StrayMark { byte_offset } => {
                    Diagnostic::StrayMark { byte_offset }
                }
            })
            .collect();
        assert_eq!(diagnostics, expected, "{}", case.id);
        assert_eq!(tamil_letters(&case.input), case.letters, "{}", case.id);

        let mut end = 0;
        for unit in units {
            assert_eq!(unit.range.start, end, "{}", case.id);
            let slice = &case.input[unit.range.clone()];
            assert!(!slice.is_empty(), "{}", case.id);
            if unit.kind == UnitKind::Letter {
                assert_eq!(unit.script, Script::Tamil, "{}", case.id);
            } else {
                assert_eq!(slice.chars().count(), 1, "{}", case.id);
            }
            end = unit.range.end;
        }
        assert_eq!(end, case.input.len(), "{}", case.id);
    }
}
