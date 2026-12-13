//! Span unit conversion (C4): bytes, 1-based scalars and UTF-16 code units.

/// The largest char boundary of `text` at or before `byte`, clamped to the
/// end of `text`.
fn floor_boundary(text: &str, byte: usize) -> usize {
    let mut b = byte.min(text.len());
    while !text.is_char_boundary(b) {
        b = b.saturating_sub(1);
    }
    b
}

/// UTF-16 code units before byte offset `byte` (0-based).
///
/// A non-boundary `byte` is a programming error; it converts as the previous
/// boundary. A `byte` past the end converts as the end.
pub fn bytes_to_utf16(text: &str, byte: usize) -> usize {
    let b = floor_boundary(text, byte);
    text.get(..b)
        .map_or(0, |prefix| prefix.chars().map(char::len_utf16).sum())
}

/// The 1-based scalar position of byte offset `byte`, as SQL uses it.
///
/// A non-boundary `byte` is a programming error; it converts as the previous
/// boundary. A `byte` past the end converts as the end.
pub fn bytes_to_scalar1(text: &str, byte: usize) -> usize {
    let b = floor_boundary(text, byte);
    text.get(..b)
        .map_or(0, |prefix| prefix.chars().count())
        .saturating_add(1)
}

/// The byte offset of UTF-16 offset `unit`, or `None` when `unit` is past the
/// end of `text` or falls between the two halves of a surrogate pair.
pub fn utf16_to_bytes(text: &str, unit: usize) -> Option<usize> {
    let mut units = 0usize;
    for (byte, c) in text.char_indices() {
        if units == unit {
            return Some(byte);
        }
        if units > unit {
            return None;
        }
        units = units.saturating_add(c.len_utf16());
    }
    (units == unit).then_some(text.len())
}
