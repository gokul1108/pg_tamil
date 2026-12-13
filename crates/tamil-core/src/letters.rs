//! Tamil letter segmentation (C3) and script classification (C4).

use core::ops::Range;
use core::str::CharIndices;
use unicode_properties::GeneralCategory::DecimalNumber;
use unicode_properties::GeneralCategoryGroup::{Number, Punctuation, Symbol};
use unicode_properties::UnicodeGeneralCategory;

use crate::{RulesVersion, Script, normalize};

/// One letter or one other scalar, with its byte range in the normalized text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unit {
    pub range: Range<usize>,
    pub kind: UnitKind,
    pub script: Script,
}

/// A stray Tamil mark has kind `Other` and script `Tamil`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnitKind {
    Letter,
    Other,
}

/// A segmentation issue at a byte offset in the normalized text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Diagnostic {
    StrayMark { byte_offset: usize },
}

// Exact C5 inventory. In particular, C2 has already folded ஶ to ஸ.
fn is_consonant(c: char) -> bool {
    "கஙசஞடணதநபமயரலவழளறனஜஷஸஹ".contains(c)
}

fn is_sign_or_pulli(c: char) -> bool {
    matches!(c, '\u{0BBE}'..='\u{0BC2}' | '\u{0BC6}'..='\u{0BC8}' | '\u{0BCA}'..='\u{0BCD}')
}

/// Script of a scalar left after matching letters and stray Tamil marks.
fn other_script(c: char) -> Script {
    match c {
        '\u{0BE6}'..='\u{0BF2}' => Script::TamilDigit,
        '\u{0BF3}'..='\u{0BFA}' | '×' | '÷' => Script::Punct,
        'a'..='z' | 'A'..='Z' | '\u{00C0}'..='\u{024F}' => Script::Latin,
        _ if c.is_whitespace() => Script::Space,
        _ => match c.general_category_group() {
            Number if c.general_category() == DecimalNumber => Script::Digit,
            Punctuation | Symbol => Script::Punct,
            _ => Script::Other,
        },
    }
}

/// Leave the cursor unchanged on a partial conjunct match.
fn consume(chars: &mut CharIndices<'_>, suffix: &str) -> bool {
    let mut probe = chars.clone();
    for expected in suffix.chars() {
        if probe.next().map(|(_, c)| c) != Some(expected) {
            return false;
        }
    }
    *chars = probe;
    true
}

pub(crate) fn units(text: &str) -> impl Iterator<Item = Unit> {
    let mut chars = text.char_indices();
    core::iter::from_fn(move || {
        let (start, c) = chars.next()?;
        let (kind, script) = match c {
            // ஸ்ரீ is complete. Only க்ஷ and ordinary consonants take a mark.
            'ஸ' if consume(&mut chars, "\u{0BCD}ரீ") => (UnitKind::Letter, Script::Tamil),
            _ if is_consonant(c) => {
                if c == 'க' {
                    consume(&mut chars, "\u{0BCD}ஷ");
                }
                if chars.as_str().starts_with(is_sign_or_pulli) {
                    chars.next();
                }
                (UnitKind::Letter, Script::Tamil)
            }
            'ஃ' | 'அ'..='ஊ' | 'எ'..='ஐ' | 'ஒ'..='ஔ' => {
                (UnitKind::Letter, Script::Tamil)
            }
            _ if is_sign_or_pulli(c) || c == '\u{0BD7}' => (UnitKind::Other, Script::Tamil),
            _ => (UnitKind::Other, other_script(c)),
        };
        Some(Unit {
            range: start..chars.offset(),
            kind,
            script,
        })
    })
}

/// Segment already-normalized text, reporting each unconsumed Tamil mark.
pub fn letters(text: &str) -> (Vec<Unit>, Vec<Diagnostic>) {
    let mut result = Vec::new();
    let mut diagnostics = Vec::new();
    for unit in units(text) {
        if unit.kind == UnitKind::Other && unit.script == Script::Tamil {
            diagnostics.push(Diagnostic::StrayMark {
                byte_offset: unit.range.start,
            });
        }
        result.push(unit);
    }
    (result, diagnostics)
}

fn letter_slices(text: &str) -> impl Iterator<Item = &str> {
    units(text)
        .filter(|unit| unit.kind == UnitKind::Letter)
        .map(|unit| &text[unit.range])
}

/// Borrow the Tamil letters of already-normalized text in source order.
pub fn tamil_letters(text: &str) -> Vec<&str> {
    letter_slices(text).collect()
}

/// Normalize raw input once and concatenate its Tamil letters without separators.
pub fn tamil_letters_only(s: &str) -> String {
    let normalized = normalize(s, RulesVersion::V1);
    letter_slices(&normalized.text).collect()
}
