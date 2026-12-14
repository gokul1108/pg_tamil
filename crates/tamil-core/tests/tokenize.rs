//! T1.3: tokens with original spans (C4).

use serde::Deserialize;
use tamil_core::{RulesVersion, Script, normalize, tokenize, tokenize_normalized};

const V1: RulesVersion = RulesVersion::V1;

#[test]
fn mixed_query_tokens() {
    let t = tokenize("முருகன் temple 12", V1);
    assert_eq!(
        t.iter()
            .map(|x| (x.script, x.start, x.end))
            .collect::<Vec<_>>(),
        [
            (Script::Tamil, 0, 21),
            (Script::Latin, 22, 28),
            (Script::Digit, 29, 31)
        ]
    );
}

#[test]
fn spans_survive_nfc_shrink() {
    let s = "\u{0B95}\u{0BC6}\u{0BBE}";
    assert_eq!(tokenize(s, V1)[0].end, 9);
}

#[test]
fn zwj_inside_word_is_one_token() {
    assert_eq!(tokenize("த\u{200D}மிழ்", V1).len(), 1);
}

#[test]
fn latin1_letters_are_latin() {
    assert_eq!(tokenize("café", V1)[0].script, Script::Latin);
}

#[test]
fn multiplication_sign_is_punct() {
    assert_eq!(tokenize("a×b", V1).len(), 2);
}

#[test]
fn tamil_digits_token() {
    assert_eq!(tokenize("௧௨", V1)[0].script, Script::TamilDigit);
}

#[test]
fn token_text_is_normalized_and_latin_case_is_kept() {
    let t = tokenize("ஶ்ரீ Muruga", V1);
    assert_eq!(t[0].text, "ஸ்ரீ");
    assert_eq!(t[1].text, "Muruga");
}

#[test]
fn stray_mark_joins_tamil_token() {
    let t = tokenize("க\u{0BD7}ம", V1);
    assert_eq!(t.len(), 1);
    assert_eq!(t[0].script, Script::Tamil);
}

#[test]
fn tokenize_normalized_returns_normalized_ranges() {
    let n = normalize("  \u{0B95}\u{0BC6}\u{0BBE} ab", V1);
    let t = tokenize_normalized(&n);
    assert_eq!(t.len(), 2);
    assert_eq!(t[0].1, 0..6);
    assert_eq!((t[0].0.start, t[0].0.end), (2, 11));
    assert_eq!(t[1].1, 7..9);
    assert_eq!(&n.text[t[1].1.clone()], t[1].0.text);
}

#[test]
fn token_native_json() {
    let t = tokenize("தமிழ்", V1);
    assert_eq!(
        serde_json::to_value(&t[0]).unwrap(),
        serde_json::json!({"text": "தமிழ்", "script": "tamil", "span": {"start": 0, "end": 15, "unit": "byte"}})
    );
}

#[test]
fn token_json_round_trips() {
    for t in tokenize("முருகன் temple 12 ௧௨", V1) {
        let json = serde_json::to_string(&t).unwrap();
        assert_eq!(serde_json::from_str::<tamil_core::Token>(&json).unwrap(), t);
    }
}

#[test]
fn token_json_rejects_non_byte_units_and_bad_spans() {
    let bad = [
        r#"{"text":"a","script":"latin","span":{"start":0,"end":1,"unit":"utf16"}}"#,
        r#"{"text":"a","script":"latin","span":{"start":0,"end":1}}"#,
        r#"{"text":"a","script":"latin","span":{"start":2,"end":1,"unit":"byte"}}"#,
        r#"{"text":"a","script":"latin","span":{"start":0,"end":1,"unit":"byte"},"extra":1}"#,
        // C4 native JSON is objects with string enums only (G1 review).
        r#"{"text":"a","script":"latin","span":{"start":0,"end":1,"unit":{"byte":null}}}"#,
        r#"{"text":"a","script":"latin","span":[0,1,"byte"]}"#,
        r#"["a","latin",{"start":0,"end":1,"unit":"byte"}]"#,
        r#"{"text":"a","script":{"latin":null},"span":{"start":0,"end":1,"unit":"byte"}}"#,
    ];
    for json in bad {
        assert!(
            serde_json::from_str::<tamil_core::Token>(json).is_err(),
            "{json}"
        );
    }
}

#[test]
fn tokens_match_c17_fixtures() {
    #[derive(Deserialize)]
    struct Case {
        id: String,
        rule: String,
        input: String,
        tokens: serde_json::Value,
    }

    let mut count = 0;
    for line in include_str!("../../../fixtures/unicode/tokens.jsonl").lines() {
        let case: Case = serde_json::from_str(line).unwrap();
        let actual = serde_json::to_value(tokenize(&case.input, V1)).unwrap();
        assert_eq!(actual, case.tokens, "{} ({})", case.id, case.rule);
        count += 1;
    }
    assert_eq!(count, 42);
}

#[test]
fn neighbouring_spans_overlap_when_provenance_is_shared() {
    // NFC reorders the two marks, so all three scalars share provenance
    // [0, 7) (C2), and both tokens map to it (C4, CR-9).
    let t = tokenize("க\u{0315}\u{0300}", V1);
    assert_eq!(
        t.iter()
            .map(|x| (x.text.as_str(), x.script, x.start, x.end))
            .collect::<Vec<_>>(),
        [
            ("க", Script::Tamil, 0, 7),
            ("\u{0300}\u{0315}", Script::Other, 0, 7)
        ]
    );
}
