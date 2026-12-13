//! C5 `compact_ascii`, version 1.
//!
//! Golden values come from `specs/contracts.md` C5 and from the independent
//! fixture set `fixtures/keys/v1.jsonl` (T3.0); none were taken from this
//! implementation.

use proptest::prelude::*;

use tamil_core::{RulesVersion, UnitKind, letters, normalize, tamil_letters_only};
use tamil_search::{CodeUnit, compact_ascii, compact_ascii_indexed};

/// Test-only C5 decoder: the inverse of `compact_ascii` on its own output.
///
/// Returns `None` on any string `compact_ascii` cannot produce.
fn decode(code: &str) -> Option<String> {
    const CONSONANTS: &[(char, char)] = &[
        ('k', 'க'),
        ('G', 'ங'),
        ('c', 'ச'),
        ('J', 'ஞ'),
        ('T', 'ட'),
        ('N', 'ண'),
        ('t', 'த'),
        ('n', 'ந'),
        ('p', 'ப'),
        ('m', 'ம'),
        ('y', 'ய'),
        ('r', 'ர'),
        ('l', 'ல'),
        ('v', 'வ'),
        ('z', 'ழ'),
        ('L', 'ள'),
        ('R', 'ற'),
        ('Q', 'ன'),
        ('j', 'ஜ'),
        ('S', 'ஷ'),
        ('s', 'ஸ'),
        ('h', 'ஹ'),
    ];
    // (code, independent vowel, vowel sign); the inherent vowel has no sign.
    const VOWELS: &[(char, char, Option<char>)] = &[
        ('a', 'அ', None),
        ('A', 'ஆ', Some('\u{0BBE}')),
        ('i', 'இ', Some('\u{0BBF}')),
        ('I', 'ஈ', Some('\u{0BC0}')),
        ('u', 'உ', Some('\u{0BC1}')),
        ('U', 'ஊ', Some('\u{0BC2}')),
        ('e', 'எ', Some('\u{0BC6}')),
        ('E', 'ஏ', Some('\u{0BC7}')),
        ('Y', 'ஐ', Some('\u{0BC8}')),
        ('o', 'ஒ', Some('\u{0BCA}')),
        ('O', 'ஓ', Some('\u{0BCB}')),
        ('W', 'ஔ', Some('\u{0BCC}')),
    ];
    let consonant = |c: char| CONSONANTS.iter().find(|&&(k, _)| k == c).map(|&(_, t)| t);
    let vowel = |c: char| VOWELS.iter().find(|&&(k, _, _)| k == c);

    let mut out = String::new();
    let mut chars = code.chars().peekable();
    while let Some(c) = chars.next() {
        if c == 'q' {
            out.push('ஃ');
        } else if c == 'x' {
            out.push(vowel(chars.next()?)?.1);
        } else {
            out.push(consonant(c)?);
            match chars.peek().copied().and_then(vowel) {
                Some(&(_, _, sign)) => {
                    chars.next();
                    out.extend(sign);
                }
                None => out.push('\u{0BCD}'),
            }
        }
    }
    Some(out)
}

/// Every golden row of the C5 table.
#[test]
fn c5_golden_rows() {
    let rows: &[(&str, &str)] = &[
        ("முத்தைத்தரு பத்தித் திருநகை", "muttYttarupattittirunakY"),
        ("அத்திக்கிறை", "xattikkiRY"),
        ("பள்ளி", "paLLi"),
        ("பல்லி", "palli"),
        ("தமிழ்", "tamiz"),
        ("என்று", "xeQRu"),
        ("திருனகை", "tiruQakY"),
        ("ஸ்ரீமுருகா", "srImurukA"),
        ("முருகன் temple 12", "murukaQ"),
    ];
    for &(tamil, expected) in rows {
        assert_eq!(compact_ascii(tamil), expected, "compact_ascii({tamil:?})");
    }
}

#[test]
fn drops_latin_digits_and_spaces() {
    assert_eq!(compact_ascii("முருகன் temple 12"), "murukaQ");
}

#[test]
fn ksha_expands() {
    assert_eq!(compact_ascii("க்ஷே"), "kSE");
    assert_eq!(compact_ascii("க்ஷ"), "kSa");
    assert_eq!(compact_ascii("க்ஷ்"), "kS");
    assert_eq!(compact_ascii("க்ஷேத்ரம்"), "kSEtram");
}

#[test]
fn every_letter_form() {
    // Independent vowels, ஃ, consonant + pulli, inherent vowel and every sign.
    assert_eq!(compact_ascii("அஆஇஈஉஊஎஏஐஒஓஔஃ"), "xaxAxixIxuxUxexExYxoxOxWq");
    assert_eq!(
        compact_ascii("ககாகிகீகுகூகெகேகைகொகோகௌக்"),
        "kakAkikIkukUkekEkYkokOkWk"
    );
    assert_eq!(
        compact_ascii("கஙசஞடணதநபமயரலவழளறனஜஷஸஹ"),
        "kaGacaJaTaNatanapamayaralavazaLaRaQajaSasaha"
    );
    assert_eq!(compact_ascii("அஃது"), "xaqtu");
}

#[test]
fn non_letters_are_dropped() {
    assert_eq!(compact_ascii(""), "");
    assert_eq!(compact_ascii("abc 123 ௧௨"), "");
    // A stray mark (C3 rule 5) is not a letter.
    assert_eq!(compact_ascii("கௌ\u{0BD7}"), "kW");
    assert_eq!(compact_ascii("\u{0BCD}க"), "ka");
}

#[test]
fn code_units_cover_output_exactly() {
    let inputs = [
        "முத்தைத்தரு பத்தித் திருநகை",
        "ஸ்ரீமுருகா",
        "க்ஷேத்ரம்",
        "முருகன் temple 12",
        "அஃது",
        "\u{0BCD}கௌ\u{0BD7} x ஐ",
        "",
        "abc",
    ];
    for input in inputs {
        let (code, units) = compact_ascii_indexed(input);
        assert_eq!(code, compact_ascii(input), "{input:?}");
        let (all_units, _) = letters(input);
        let letter_indices: Vec<usize> = all_units
            .iter()
            .enumerate()
            .filter(|(_, u)| u.kind == UnitKind::Letter)
            .map(|(i, _)| i)
            .collect();
        assert_eq!(
            units.iter().map(|u| u.unit_index).collect::<Vec<_>>(),
            letter_indices,
            "one code unit per letter, in order: {input:?}"
        );
        let mut next = 0;
        for CodeUnit {
            code: range,
            unit_index,
        } in &units
        {
            assert_eq!(range.start, next, "contiguous: {input:?}");
            assert!(range.end > range.start, "non-empty: {input:?}");
            let letter = &input[all_units[*unit_index].range.clone()];
            assert_eq!(
                decode(&code[range.clone()]).as_deref(),
                Some(letter),
                "code range decodes to its letter: {input:?}"
            );
            next = range.end;
        }
        assert_eq!(next, code.len(), "covers the whole output: {input:?}");
    }
}

#[test]
fn indexed_golden_ranges() {
    let (code, units) = compact_ascii_indexed("க்ஷே ஸ்ரீ அ");
    assert_eq!(code, "kSEsrIxa");
    assert_eq!(
        units,
        vec![
            CodeUnit {
                code: 0..3,
                unit_index: 0
            },
            CodeUnit {
                code: 3..6,
                unit_index: 2
            },
            CodeUnit {
                code: 6..8,
                unit_index: 4
            },
        ]
    );
}

#[test]
fn decoder_round_trips_goldens() {
    assert_eq!(
        decode("muttYttarupattittirunakY").as_deref(),
        Some("முத்தைத்தருபத்தித்திருநகை")
    );
    assert_eq!(decode("srImurukA").as_deref(), Some("ஸ்ரீமுருகா"));
    assert_eq!(decode("xaqtu").as_deref(), Some("அஃது"));
    assert_eq!(decode("xq"), None);
}

/// Minimal JSON string reader for the fixture file (no new dependencies).
fn json_string_field(line: &str, field: &str) -> Option<String> {
    let key = format!("\"{field}\":");
    let rest = line[line.find(&key)? + key.len()..].trim_start();
    let mut chars = rest.strip_prefix('"')?.chars();
    let mut out = String::new();
    let hex4 = |chars: &mut core::str::Chars<'_>| -> Option<u32> {
        let s: String = chars.by_ref().take(4).collect();
        u32::from_str_radix(&s, 16).ok()
    };
    loop {
        match chars.next()? {
            '"' => return Some(out),
            '\\' => match chars.next()? {
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                '/' => out.push('/'),
                'b' => out.push('\u{8}'),
                'f' => out.push('\u{C}'),
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                'u' => {
                    let hi = hex4(&mut chars)?;
                    let scalar = if (0xD800..0xDC00).contains(&hi) {
                        if chars.next()? != '\\' || chars.next()? != 'u' {
                            return None;
                        }
                        let lo = hex4(&mut chars)?;
                        0x10000 + ((hi - 0xD800) << 10) + (lo - 0xDC00)
                    } else {
                        hi
                    };
                    out.push(char::from_u32(scalar)?);
                }
                _ => return None,
            },
            c => out.push(c),
        }
    }
}

/// Cross-check against the independent T3.0 key fixtures.
#[test]
fn fixture_keys_v1_compact_ascii() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/keys/v1.jsonl");
    let text = std::fs::read_to_string(path).expect("read fixtures/keys/v1.jsonl");
    let mut checked = 0;
    let mut failures = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let id = json_string_field(line, "id").expect("id");
        let Some(expected) = json_string_field(line, "compact_ascii") else {
            continue;
        };
        let normalized = json_string_field(line, "normalized").expect("normalized");
        let actual = compact_ascii(&normalized);
        if actual != expected {
            failures.push(format!("{id}: expected {expected:?}, got {actual:?}"));
        }
        checked += 1;
    }
    assert!(
        failures.is_empty(),
        "fixture mismatches:\n{}",
        failures.join("\n")
    );
    assert_eq!(checked, 110, "every case with a compact_ascii field");
}

fn arb_text() -> impl Strategy<Value = String> {
    let scalar = prop_oneof![
        6 => (0x0B80u32..=0x0BFF).prop_filter_map("scalar", char::from_u32),
        2 => prop::sample::select(vec![
            ' ', 'a', 'Z', '1', '-', '.', '\u{200D}', '\u{200C}', '\u{00A0}', 'ஶ', 'ஷ', 'ஸ',
            '\u{0BCD}', 'ர', 'ீ', 'க',
        ]),
        1 => any::<char>(),
    ];
    prop::collection::vec(scalar, 0..24).prop_map(|v| v.into_iter().collect())
}

proptest! {
    #[test]
    fn decode_inverts_compact_ascii(s in arb_text()) {
        let normalized = normalize(&s, RulesVersion::V1).text;
        let code = compact_ascii(&normalized);
        prop_assert!(code.bytes().all(|b| b.is_ascii_alphabetic()));
        prop_assert_eq!(decode(&code), Some(tamil_letters_only(&s)));
    }

    #[test]
    fn indexed_matches_plain(s in arb_text()) {
        let normalized = normalize(&s, RulesVersion::V1).text;
        let (code, units) = compact_ascii_indexed(&normalized);
        prop_assert_eq!(&code, &compact_ascii(&normalized));
        let mut next = 0;
        for unit in &units {
            prop_assert_eq!(unit.code.start, next);
            prop_assert!(unit.code.end > unit.code.start);
            next = unit.code.end;
        }
        prop_assert_eq!(next, code.len());
    }
}
