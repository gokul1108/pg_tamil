//! T1.5: no public function panics on any `&str` (C12), and every token span
//! lies inside the input on char boundaries (C4).

use proptest::prelude::*;
use tamil_core::span::{bytes_to_scalar1, bytes_to_utf16, utf16_to_bytes};
use tamil_core::{
    AnalysisError, Diagnostic, RulesVersion, Token, UnitKind, letters, normalize, tamil_letters,
    tamil_letters_only, tokenize, tokenize_normalized,
};

const V1: RulesVersion = RulesVersion::V1;

/// Calls every public function of the crate on `s` and checks the span
/// invariants. Any panic, or a failed check, fails the case.
fn exercise(s: &str) -> Result<(), TestCaseError> {
    // Rules versions (C1).
    let len = u32::try_from(s.len()).unwrap_or(u32::MAX);
    for v in [0, 1, 2, len] {
        match RulesVersion::try_from(v) {
            Ok(r) => prop_assert_eq!(u32::from(r), 1),
            Err(e) => {
                prop_assert_eq!(&e, &AnalysisError::UnknownRulesVersion { version: v });
                prop_assert!(!e.to_string().is_empty());
            }
        }
    }

    // normalize and its offset map (C2).
    let n = normalize(s, V1);
    let t = &n.text;
    for p in (0..=t.len() + 2).chain([usize::MAX]) {
        let o = n.map.to_original(p);
        prop_assert!(
            o <= s.len() && s.is_char_boundary(o),
            "to_original({p}) = {o}"
        );
    }
    for (a, b) in [
        (0, t.len()),
        (0, usize::MAX),
        (t.len(), 0),
        (usize::MAX, usize::MAX),
        (1, 1),
    ] {
        let r = n.map.to_original_range(a..b);
        prop_assert!(r.start <= r.end && r.end <= s.len());
        prop_assert!(s.is_char_boundary(r.start) && s.is_char_boundary(r.end));
    }

    // letters on the raw input and on the normalized text (C3).
    for text in [s, t.as_str()] {
        let (units, diagnostics) = letters(text);
        let mut end = 0;
        for u in &units {
            prop_assert_eq!(u.range.start, end);
            prop_assert!(u.range.start < u.range.end && u.range.end <= text.len());
            prop_assert!(text.is_char_boundary(u.range.end));
            end = u.range.end;
        }
        prop_assert_eq!(end, text.len());
        for d in &diagnostics {
            let Diagnostic::StrayMark { byte_offset } = *d;
            prop_assert!(
                units
                    .iter()
                    .any(|u| u.range.start == byte_offset && u.kind == UnitKind::Other)
            );
        }
        let letter_count = units.iter().filter(|u| u.kind == UnitKind::Letter).count();
        prop_assert_eq!(tamil_letters(text).len(), letter_count);
    }
    let only = tamil_letters_only(s);
    prop_assert_eq!(only, tamil_letters(t).concat());

    // tokenize (C4): spans inside the input, on char boundaries.
    let tokens = tokenize(s, V1);
    for tok in &tokens {
        check_token_span(s, tok)?;
        prop_assert!(!tok.text.is_empty());
        let json = serde_json::to_string(tok).map_err(|e| TestCaseError::fail(e.to_string()))?;
        let back: Token =
            serde_json::from_str(&json).map_err(|e| TestCaseError::fail(e.to_string()))?;
        prop_assert_eq!(&back, tok);
    }
    let with_ranges = tokenize_normalized(&n);
    prop_assert_eq!(with_ranges.len(), tokens.len());
    let mut prev_end = 0;
    for ((tok, range), plain) in with_ranges.iter().zip(&tokens) {
        prop_assert_eq!(tok, plain);
        prop_assert!(range.start >= prev_end && range.start < range.end);
        prop_assert_eq!(t.get(range.clone()), Some(tok.text.as_str()));
        prev_end = range.end;
    }

    // Token JSON from arbitrary text never panics.
    let _ = serde_json::from_str::<Token>(s);

    // Span helpers (C4), on every byte and UTF-16 offset and a little past.
    let utf16_len: usize = s.chars().map(char::len_utf16).sum();
    let scalars = s.chars().count();
    for byte in (0..=s.len() + 2).chain([usize::MAX]) {
        let u = bytes_to_utf16(s, byte);
        prop_assert!(u <= utf16_len);
        let k = bytes_to_scalar1(s, byte);
        prop_assert!(k >= 1 && k <= scalars + 1);
        if s.is_char_boundary(byte) {
            prop_assert_eq!(utf16_to_bytes(s, u), Some(byte));
        }
    }
    for unit in (0..=utf16_len + 2).chain([usize::MAX]) {
        match utf16_to_bytes(s, unit) {
            Some(b) => {
                prop_assert!(b <= s.len() && s.is_char_boundary(b));
                prop_assert_eq!(bytes_to_utf16(s, b), unit);
            }
            None => {
                // Only past the end, or between the halves of a surrogate pair.
                let on_boundary = unit == 0
                    || s.chars()
                        .scan(0usize, |acc, c| {
                            *acc += c.len_utf16();
                            Some(*acc)
                        })
                        .any(|b| b == unit);
                prop_assert!(
                    unit > utf16_len || !on_boundary,
                    "utf16_to_bytes({unit}) = None"
                );
            }
        }
    }
    Ok(())
}

fn check_token_span(s: &str, tok: &Token) -> Result<(), TestCaseError> {
    prop_assert!(
        tok.start <= tok.end && tok.end <= s.len(),
        "span {}..{} outside input of {} bytes",
        tok.start,
        tok.end,
        s.len()
    );
    prop_assert!(
        s.is_char_boundary(tok.start) && s.is_char_boundary(tok.end),
        "span {}..{} not on char boundaries",
        tok.start,
        tok.end
    );
    prop_assert!(tok.start < tok.end, "empty span for {:?}", tok.text);
    Ok(())
}

/// Scalars that drive the interesting rules: Tamil block, joiners, combining
/// marks that reorder, C2 spaces and punctuation, surrogate-pair scalars.
fn interesting_char() -> impl Strategy<Value = char> {
    prop_oneof![
        4 => proptest::char::range('\u{0B80}', '\u{0BFF}'),
        1 => proptest::char::range('\u{0000}', '\u{007F}'),
        1 => proptest::sample::select(vec![
            '\u{200B}', '\u{200C}', '\u{200D}', '\u{00AD}', '\u{FEFF}', '\u{2060}',
            '\u{00A0}', '\u{2000}', '\u{200A}', '\u{202F}', '\u{205F}', '\u{3000}',
            '\u{2028}', '\u{2026}', '\u{2013}', '\u{2014}', '\u{0300}', '\u{0315}',
            '\u{0F73}', '\u{00E9}', '\u{00D7}', '\u{11FC0}', '\u{1F642}',
        ]),
        1 => any::<char>(),
    ]
}

fn interesting_string() -> impl Strategy<Value = String> {
    proptest::collection::vec(interesting_char(), 0..=96).prop_map(|v| v.into_iter().collect())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]

    #[test]
    fn no_panic_on_arbitrary_strings(s in any::<String>()) {
        exercise(&s)?;
    }

    #[test]
    fn no_panic_on_tamil_heavy_strings(s in interesting_string()) {
        exercise(&s)?;
    }
}

#[test]
fn no_panic_on_edge_inputs() {
    let long_marks = "\u{0F73}".repeat(400);
    let long_tamil = "க\u{0BC6}\u{200D}\u{0BBE}".repeat(400);
    for s in [
        "",
        " ",
        "\u{200D}",
        "\u{0BCD}",
        "\u{0BD7}\u{0BD7}",
        "ஸ்ரீ\u{0BBF}",
        "க்ஷ\u{0BC7}\u{0BC7}",
        "-…..-",
        "\u{11FC0}",
        "\u{0315}\u{0300}",
        long_marks.as_str(),
        long_tamil.as_str(),
    ] {
        if let Err(e) = exercise(s) {
            panic!("{s:?}: {e}");
        }
    }
}
