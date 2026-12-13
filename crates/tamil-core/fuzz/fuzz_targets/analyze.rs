#![no_main]

//! Calls every public tamil-core function on the input (C12) and checks the
//! span invariants (C2, C3, C4). Any panic or failed assertion is a crash.

use libfuzzer_sys::fuzz_target;
use tamil_core::span::{bytes_to_scalar1, bytes_to_utf16, utf16_to_bytes};
use tamil_core::{
    Diagnostic, RulesVersion, UnitKind, letters, normalize, tamil_letters, tamil_letters_only,
    tokenize, tokenize_normalized,
};

fn analyze(s: &str) {
    let v1 = RulesVersion::V1;

    // Rules versions (C1).
    for v in [0, 1, 2, s.len() as u32] {
        if let Err(e) = RulesVersion::try_from(v) {
            let _ = e.to_string();
        }
    }

    // normalize and its offset map (C2).
    let n = normalize(s, v1);
    let t = &n.text;
    let mut prev = 0;
    for p in t.char_indices().map(|(i, _)| i).chain([t.len()]) {
        let o = n.map.to_original(p);
        assert!(
            o <= s.len() && s.is_char_boundary(o),
            "to_original({p}) = {o}"
        );
        assert!(o >= prev, "offset map not monotonic at {p}");
        prev = o;
    }
    for p in [t.len() + 1, usize::MAX] {
        let o = n.map.to_original(p);
        assert!(o <= s.len() && s.is_char_boundary(o));
    }
    for (a, b) in [(0, t.len()), (0, usize::MAX), (t.len(), 0), (1, 1)] {
        let r = n.map.to_original_range(a..b);
        assert!(r.start <= r.end && r.end <= s.len());
        assert!(s.is_char_boundary(r.start) && s.is_char_boundary(r.end));
    }

    // letters (C3), on the raw input and on the normalized text.
    for text in [s, t.as_str()] {
        let (units, diagnostics) = letters(text);
        let mut end = 0;
        for u in &units {
            assert_eq!(u.range.start, end);
            assert!(u.range.start < u.range.end && text.is_char_boundary(u.range.end));
            end = u.range.end;
        }
        assert_eq!(end, text.len());
        for d in &diagnostics {
            let Diagnostic::StrayMark { byte_offset } = *d;
            assert!(
                units
                    .iter()
                    .any(|u| u.range.start == byte_offset && u.kind == UnitKind::Other)
            );
        }
        let _ = tamil_letters(text);
    }
    assert_eq!(tamil_letters_only(s), tamil_letters(t).concat());

    // tokenize (C4): spans inside the input, on char boundaries.
    let tokens = tokenize(s, v1);
    for tok in &tokens {
        assert!(
            tok.start < tok.end && tok.end <= s.len(),
            "span {}..{}",
            tok.start,
            tok.end
        );
        assert!(s.is_char_boundary(tok.start) && s.is_char_boundary(tok.end));
    }
    let with_ranges = tokenize_normalized(&n);
    assert_eq!(with_ranges.len(), tokens.len());
    for ((tok, range), plain) in with_ranges.iter().zip(&tokens) {
        assert_eq!(tok, plain);
        assert_eq!(t.get(range.clone()), Some(tok.text.as_str()));
    }

    // Span helpers (C4).
    let utf16_len: usize = s.chars().map(char::len_utf16).sum();
    for (byte, _) in s.char_indices().chain([(s.len(), ' ')]) {
        let u = bytes_to_utf16(s, byte);
        assert_eq!(utf16_to_bytes(s, u), Some(byte));
        let _ = bytes_to_scalar1(s, byte);
    }
    for byte in [s.len() + 1, usize::MAX] {
        assert_eq!(bytes_to_utf16(s, byte), utf16_len);
        let _ = bytes_to_scalar1(s, byte);
    }
    for unit in [utf16_len + 1, usize::MAX] {
        assert_eq!(utf16_to_bytes(s, unit), None);
    }
}

fuzz_target!(|data: &[u8]| {
    // Valid UTF-8 as is; anything else through lossy decoding, so every
    // input reaches the core.
    match std::str::from_utf8(data) {
        Ok(s) => analyze(s),
        Err(_) => analyze(&String::from_utf8_lossy(data)),
    }
});
