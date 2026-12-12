//! C7 `roman_skeleton`, version 1: the space-free retrieval key derived from a
//! `roman_key`.
//!
//! The six steps run exactly once, in order. In steps 2–4 every listed rule
//! is its own left-to-right, non-overlapping pass over the whole string, and
//! each rule sees the output of the rules before it (C7 pass semantics).

/// Step 2 digraphs, in contract order.
const DIGRAPHS: [(&[u8], &[u8]); 9] = [
    (b"zh", b"l"),
    (b"sh", b"s"),
    (b"ch", b"s"),
    (b"th", b"t"),
    (b"dh", b"t"),
    (b"kh", b"k"),
    (b"gh", b"k"),
    (b"ph", b"p"),
    (b"bh", b"p"),
];

/// Step 3 single letters, in contract order. `h` deletion follows them.
const SINGLES: [(&[u8], &[u8]); 10] = [
    (b"d", b"t"),
    (b"g", b"k"),
    (b"b", b"p"),
    (b"f", b"p"),
    (b"j", b"s"),
    (b"c", b"s"),
    (b"z", b"l"),
    (b"q", b"k"),
    (b"w", b"v"),
    (b"x", b"ks"),
];

/// Step 4 vowels, in contract order.
const VOWELS: [(&[u8], &[u8]); 7] = [
    (b"aa", b"a"),
    (b"ee", b"i"),
    (b"ii", b"i"),
    (b"oo", b"u"),
    (b"uu", b"u"),
    (b"ae", b"e"),
    (b"ei", b"ai"),
];

/// C7 `roman_skeleton`. The output contains only bytes `a`–`z`.
///
/// Not idempotent: never re-skeletonize a skeleton.
#[must_use]
pub fn roman_skeleton(roman: &str) -> String {
    // Step 1: lowercase, then keep only `a`–`z`.
    let mut s: Vec<u8> = roman
        .chars()
        .flat_map(char::to_lowercase)
        .filter(char::is_ascii_lowercase)
        .map(|c| c as u8)
        .collect();

    // Step 2.
    for (from, to) in DIGRAPHS {
        s = replace_pass(&s, from, to);
    }
    // Step 3.
    for (from, to) in SINGLES {
        s = replace_pass(&s, from, to);
    }
    s.retain(|&b| b != b'h');
    // Step 4.
    for (from, to) in VOWELS {
        s = replace_pass(&s, from, to);
    }
    // Step 5: collapse each run of one repeated letter.
    s.dedup();
    // Step 6.
    s = replace_pass(&s, b"ntr", b"nr");

    // Every byte is `a`–`z`, so this cannot fail; fall back to empty rather
    // than panic.
    String::from_utf8(s).unwrap_or_default()
}

/// One left-to-right, non-overlapping pass replacing `from` with `to`.
fn replace_pass(s: &[u8], from: &[u8], to: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len() + s.len() / from.len().max(1));
    let mut i = 0;
    while i < s.len() {
        if s[i..].starts_with(from) {
            out.extend_from_slice(to);
            i += from.len();
        } else {
            out.push(s[i]);
            i += 1;
        }
    }
    out
}
