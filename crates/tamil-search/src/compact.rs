//! C5 `compact_ascii`, version 1: an injective ASCII encoding of the Tamil
//! letters of a C2-normalized string.
//!
//! Every non-letter C3 unit is dropped. Conjuncts are expanded (C3): `க்ஷ`
//! encodes as க்+ஷ(+sign) and `ஸ்ரீ` as ஸ்+ரீ, which falls out of encoding each
//! letter scalar by scalar.

use std::ops::Range;

use tamil_core::{UnitKind, letters};

/// One emitted letter: its byte range in the `compact_ascii` output and the
/// index of its C3 unit in `letters(normalized).0`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CodeUnit {
    pub code: Range<usize>,
    pub unit_index: usize,
}

const PULLI: char = '\u{0BCD}';

/// C5 consonant table.
fn consonant_code(c: char) -> Option<char> {
    Some(match c {
        'க' => 'k',
        'ங' => 'G',
        'ச' => 'c',
        'ஞ' => 'J',
        'ட' => 'T',
        'ண' => 'N',
        'த' => 't',
        'ந' => 'n',
        'ப' => 'p',
        'ம' => 'm',
        'ய' => 'y',
        'ர' => 'r',
        'ல' => 'l',
        'வ' => 'v',
        'ழ' => 'z',
        'ள' => 'L',
        'ற' => 'R',
        'ன' => 'Q',
        'ஜ' => 'j',
        'ஷ' => 'S',
        'ஸ' => 's',
        'ஹ' => 'h',
        _ => return None,
    })
}

/// C5 vowel table, vowel signs.
fn sign_code(c: char) -> Option<char> {
    Some(match c {
        '\u{0BBE}' => 'A',
        '\u{0BBF}' => 'i',
        '\u{0BC0}' => 'I',
        '\u{0BC1}' => 'u',
        '\u{0BC2}' => 'U',
        '\u{0BC6}' => 'e',
        '\u{0BC7}' => 'E',
        '\u{0BC8}' => 'Y',
        '\u{0BCA}' => 'o',
        '\u{0BCB}' => 'O',
        '\u{0BCC}' => 'W',
        _ => return None,
    })
}

/// C5 vowel table, independent vowels.
fn independent_code(c: char) -> Option<char> {
    Some(match c {
        'அ' => 'a',
        'ஆ' => 'A',
        'இ' => 'i',
        'ஈ' => 'I',
        'உ' => 'u',
        'ஊ' => 'U',
        'எ' => 'e',
        'ஏ' => 'E',
        'ஐ' => 'Y',
        'ஒ' => 'o',
        'ஓ' => 'O',
        'ஔ' => 'W',
        _ => return None,
    })
}

/// Append the C5 encoding of one C3 letter (conjuncts expanded).
fn encode_letter(letter: &str, out: &mut String) {
    let mut chars = letter.chars().peekable();
    while let Some(c) = chars.next() {
        if let Some(code) = consonant_code(c) {
            out.push(code);
            match chars.peek().copied() {
                Some(PULLI) => {
                    chars.next();
                }
                Some(sign) if sign_code(sign).is_some() => {
                    chars.next();
                    out.extend(sign_code(sign));
                }
                _ => out.push('a'),
            }
        } else if let Some(code) = independent_code(c) {
            out.push('x');
            out.push(code);
        } else if c == 'ஃ' {
            out.push('q');
        }
        // C3 never puts any other scalar in a `Letter` unit.
    }
}

/// The C5 `compact_ascii` key of already-normalized text.
pub fn compact_ascii(normalized: &str) -> String {
    compact_ascii_indexed(normalized).0
}

/// `compact_ascii` plus, for each emitted letter, its code range and C3 unit
/// index.
pub fn compact_ascii_indexed(normalized: &str) -> (String, Vec<CodeUnit>) {
    let (units, _) = letters(normalized);
    let mut out = String::with_capacity(normalized.len());
    let mut code_units = Vec::new();
    for (unit_index, unit) in units.iter().enumerate() {
        if unit.kind != UnitKind::Letter {
            continue;
        }
        let start = out.len();
        encode_letter(&normalized[unit.range.clone()], &mut out);
        code_units.push(CodeUnit {
            code: start..out.len(),
            unit_index,
        });
    }
    (out, code_units)
}
