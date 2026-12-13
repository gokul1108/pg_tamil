//! C6 `roman_key`, version 1.
//!
//! Every C4 Tamil and Latin token is processed on its own. A Tamil token is
//! expanded into component units (C3 conjunct expansion) and each consonant is
//! romanized by the first matching C6 context row. Latin tokens are lowercased.

use tamil_core::{Script, Unit, UnitKind, letters};

const PULLI: char = '\u{0BCD}';
const SRI: &str = "ஸ்ரீ";
const KSSA: &str = "க்ஷ";

/// How a consonant is written in one expanded unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Form {
    Pulli,
    Inherent,
    Sign(char),
}

/// One expanded unit of a Tamil token.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Part {
    Consonant(char, Form),
    Vowel(char),
    Aytham,
    /// A stray mark: emits nothing but still blocks context (CR-9).
    Other,
}

/// An expanded unit and the index of the C3 unit it came from.
#[derive(Debug, Clone, Copy)]
struct Expanded {
    part: Part,
    unit: usize,
}

/// C6 base value of a consonant.
fn consonant_base(c: char) -> &'static str {
    match c {
        'க' => "k",
        'ங' => "ng",
        'ச' => "s",
        'ஞ' => "nj",
        'ட' => "d",
        'ண' => "n",
        'த' => "th",
        'ந' => "n",
        'ப' => "p",
        'ம' => "m",
        'ய' => "y",
        'ர' => "r",
        'ல' => "l",
        'வ' => "v",
        'ழ' => "zh",
        'ள' => "l",
        'ற' => "r",
        'ன' => "n",
        'ஜ' => "j",
        'ஷ' => "sh",
        'ஸ' => "s",
        'ஹ' => "h",
        _ => "",
    }
}

/// C6 value of an independent vowel or of the matching vowel sign.
fn vowel_roman(c: char) -> &'static str {
    match c {
        'அ' => "a",
        'ஆ' | '\u{0BBE}' => "aa",
        'இ' | '\u{0BBF}' => "i",
        'ஈ' | '\u{0BC0}' => "ee",
        'உ' | '\u{0BC1}' => "u",
        'ஊ' | '\u{0BC2}' => "oo",
        'எ' | '\u{0BC6}' => "e",
        'ஏ' | '\u{0BC7}' => "e",
        'ஐ' | '\u{0BC8}' => "ai",
        'ஒ' | '\u{0BCA}' => "o",
        'ஓ' | '\u{0BCB}' => "o",
        'ஔ' | '\u{0BCC}' => "au",
        _ => "",
    }
}

/// The form given by what follows a consonant scalar in its letter.
fn form_of(after: &str) -> Form {
    match after.chars().next() {
        None => Form::Inherent,
        Some(PULLI) => Form::Pulli,
        Some(sign) => Form::Sign(sign),
    }
}

/// Expand one C3 letter (other than an initial ஸ்ரீ) into component units.
fn expand_letter(text: &str, unit: usize, out: &mut Vec<Expanded>) {
    let mut push = |part| out.push(Expanded { part, unit });
    if text == SRI {
        push(Part::Consonant('ஸ', Form::Pulli));
        push(Part::Consonant('ர', Form::Sign('\u{0BC0}')));
    } else if let Some(after) = text.strip_prefix(KSSA) {
        push(Part::Consonant('க', Form::Pulli));
        push(Part::Consonant('ஷ', form_of(after)));
    } else if let Some(c) = text.chars().next() {
        let after = &text[c.len_utf8()..];
        if c == 'ஃ' {
            push(Part::Aytham);
        } else if consonant_base(c).is_empty() {
            push(Part::Vowel(c));
        } else {
            push(Part::Consonant(c, form_of(after)));
        }
    }
}

/// Romanize one consonant by the C6 context rows (first match wins).
fn consonant_roman(prev: Option<Part>, c: char, form: Form, next: Option<Part>) -> &'static str {
    let prev_pulli = |x: char| prev == Some(Part::Consonant(x, Form::Pulli));
    let prev_vowel = matches!(
        prev,
        Some(Part::Vowel(_) | Part::Consonant(_, Form::Inherent | Form::Sign(_)))
    );
    let next_is = |x: char| matches!(next, Some(Part::Consonant(n, _)) if n == x);
    let pulli = form == Form::Pulli;
    let geminate_first = pulli && next_is(c);
    let geminate_second = prev_pulli(c);
    let geminate = geminate_first || geminate_second;
    match c {
        'க' if geminate => "k",              // 1
        'க' if prev_pulli('ங') => "g",       // 2
        'க' if prev_vowel && !pulli => "g",  // 3
        'ச' if geminate => "ch",             // 4
        'ச' if prev_pulli('ஞ') => "j",       // 5
        'ட' if geminate => "t",              // 6
        'ட' => "d",                          // 7
        'த' if prev_pulli('ந') => "dh",      // 8
        'ப' if prev_pulli('ம') => "b",       // 9
        'ற' if geminate_first => "t",        // 10
        'ற' if geminate_second => "r",       // 11
        'ற' if prev_pulli('ன') => "dr",      // 12
        'ங' if pulli && next_is('க') => "n", // 13
        'ஞ' if pulli && next_is('ச') => "n", // 14
        _ => consonant_base(c),
    }
}

/// Romanize a run of expanded units with no context before or after it.
fn romanize_parts(parts: &[Expanded], out: &mut String, prov: &mut Vec<Option<usize>>) {
    for (i, e) in parts.iter().enumerate() {
        let prev = i.checked_sub(1).and_then(|j| parts.get(j)).map(|p| p.part);
        let next = parts.get(i + 1).map(|p| p.part);
        match e.part {
            Part::Consonant(c, form) => {
                out.push_str(consonant_roman(prev, c, form, next));
                match form {
                    Form::Pulli => {}
                    Form::Inherent => out.push('a'),
                    Form::Sign(sign) => out.push_str(vowel_roman(sign)),
                }
            }
            Part::Vowel(v) => out.push_str(vowel_roman(v)),
            Part::Aytham => out.push('h'),
            Part::Other => {}
        }
        prov.resize(out.len(), Some(e.unit));
    }
}

/// One C3 unit of a token: its index, its text and its kind.
#[derive(Debug, Clone, Copy)]
struct Item<'a> {
    unit: usize,
    text: &'a str,
    kind: UnitKind,
}

/// Transliterate one Tamil token.
fn romanize_tamil(items: &[Item<'_>], out: &mut String, prov: &mut Vec<Option<usize>>) {
    let mut rest = items;
    // An initial ஸ்ரீ is `sri`, and context restarts after it.
    if let Some((first, after)) = items.split_first()
        && first.kind == UnitKind::Letter
        && first.text == SRI
    {
        out.push_str("sri");
        prov.resize(out.len(), Some(first.unit));
        rest = after;
    }
    let mut parts = Vec::with_capacity(rest.len() + 1);
    for item in rest {
        match item.kind {
            UnitKind::Letter => expand_letter(item.text, item.unit, &mut parts),
            UnitKind::Other => parts.push(Expanded {
                part: Part::Other,
                unit: item.unit,
            }),
        }
    }
    romanize_parts(&parts, out, prov);
}

/// Lowercase one Latin token. Each Latin scalar is its own unit.
fn lowercase_latin(items: &[Item<'_>], out: &mut String, prov: &mut Vec<Option<usize>>) {
    for item in items {
        for c in item.text.chars() {
            out.extend(c.to_lowercase());
        }
        prov.resize(out.len(), Some(item.unit));
    }
}

/// The C4 tokens C6 keeps: maximal runs of Tamil or Latin units.
fn tokens<'a>(normalized: &'a str, units: &[Unit]) -> Vec<(Script, Vec<Item<'a>>)> {
    let mut runs: Vec<(Script, Vec<Item<'a>>)> = Vec::new();
    let mut prev_script: Option<Script> = None;
    for (i, unit) in units.iter().enumerate() {
        let script = unit.script;
        let continues = prev_script == Some(script);
        // Space and Punct only separate tokens; every other script forms them.
        prev_script = match script {
            Script::Space | Script::Punct => None,
            s => Some(s),
        };
        if !matches!(script, Script::Tamil | Script::Latin) {
            continue;
        }
        let Some(text) = normalized.get(unit.range.clone()) else {
            continue;
        };
        let item = Item {
            unit: i,
            text,
            kind: unit.kind,
        };
        match runs.last_mut() {
            Some((_, items)) if continues => items.push(item),
            _ => runs.push((script, vec![item])),
        }
    }
    runs
}

/// C6 `roman_key` of C2-normalized text.
pub fn roman_key(normalized: &str) -> String {
    roman_key_indexed(normalized).0
}

/// C6 `roman_key` with, for each output byte, the index of the C3 unit it
/// came from. A space that joins two tokens is `None`.
pub fn roman_key_indexed(normalized: &str) -> (String, Vec<Option<usize>>) {
    let (units, _) = letters(normalized);
    let mut out = String::new();
    let mut prov: Vec<Option<usize>> = Vec::new();
    let mut token = String::new();
    let mut token_prov: Vec<Option<usize>> = Vec::new();
    for (script, items) in tokens(normalized, &units) {
        token.clear();
        token_prov.clear();
        match script {
            Script::Tamil => romanize_tamil(&items, &mut token, &mut token_prov),
            _ => lowercase_latin(&items, &mut token, &mut token_prov),
        }
        if token.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
            prov.push(None);
        }
        out.push_str(&token);
        prov.extend_from_slice(&token_prov);
    }
    (out, prov)
}
