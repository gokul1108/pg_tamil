//! T1.3: span unit conversion (C4).

use tamil_core::span;

#[test]
fn utf16_golden() {
    let l = "முத்தைத்தரு பத்தித் திருநகை";
    assert_eq!(span::bytes_to_utf16(l, 55), 19);
    assert_eq!(span::bytes_to_utf16(l, 33), 11);
}

#[test]
fn supplementary_plane_counts_two_utf16() {
    let s = "\u{11FC0}த";
    assert_eq!(span::bytes_to_utf16(s, 4), 2);
}

#[test]
fn utf16_to_bytes_golden() {
    let l = "முத்தைத்தரு பத்தித் திருநகை";
    assert_eq!(span::utf16_to_bytes(l, 19), Some(55));
    assert_eq!(span::utf16_to_bytes(l, 999), None);
}

#[test]
fn utf16_inside_surrogate_pair_is_none() {
    let s = "\u{11FC0}த";
    assert_eq!(span::utf16_to_bytes(s, 2), Some(4));
    assert_eq!(span::utf16_to_bytes(s, 1), None);
}

#[test]
fn scalar1_is_one_based() {
    assert_eq!(span::bytes_to_scalar1("தமிழ்", 0), 1);
    assert_eq!(span::bytes_to_scalar1("தமிழ்", 6), 3);
}

#[test]
fn end_of_text_converts() {
    let s = "a\u{11FC0}த";
    assert_eq!(span::bytes_to_utf16(s, s.len()), 4);
    assert_eq!(span::utf16_to_bytes(s, 4), Some(s.len()));
    assert_eq!(span::utf16_to_bytes(s, 5), None);
    assert_eq!(span::bytes_to_scalar1(s, s.len()), 4);
    assert_eq!(span::utf16_to_bytes("", 0), Some(0));
}

#[test]
fn non_boundary_byte_uses_previous_boundary() {
    let s = "aதb";
    assert_eq!(span::bytes_to_utf16(s, 2), 1);
    assert_eq!(span::bytes_to_scalar1(s, 3), 2);
    // Past the end clamps to the end rather than panicking.
    assert_eq!(span::bytes_to_utf16(s, 99), 3);
    assert_eq!(span::bytes_to_scalar1(s, 99), 4);
}
