//! C7 `roman_skeleton`, version 1: the space-free retrieval key derived from a
//! `roman_key`.
//!
//! The six steps run exactly once, in order. In steps 2–4 every listed rule
//! is its own left-to-right, non-overlapping pass over the whole string, and
//! each rule sees the output of the rules before it (C7 pass semantics).

use std::ops::Range;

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

/// Inclusive `(min, max)` C3 unit indices a character came from, or `None`
/// when none of its sources has a `Some` unit.
type Units = Option<(usize, usize)>;

/// One working character: an ASCII byte plus its provenance.
type Ch = (u8, Units);

fn union(a: Units, b: Units) -> Units {
    match (a, b) {
        (Some((a0, a1)), Some((b0, b1))) => Some((a0.min(b0), a1.max(b1))),
        (x, None) | (None, x) => x,
    }
}

/// C7 `roman_skeleton`. The output contains only bytes `a`–`z`.
///
/// Not idempotent: never re-skeletonize a skeleton.
#[must_use]
pub fn roman_skeleton(roman: &str) -> String {
    to_string(&skeletonize(roman, &[]))
}

/// C7 `roman_skeleton_indexed` (with CR-8).
///
/// `prov` has one entry per byte of `roman`, as `roman_key_indexed` returns
/// it; bytes past its end count as `None`. Each output character gets the
/// range `min..max + 1` of the C3 units it came from. The string is always
/// `roman_skeleton(roman)`, whatever `prov` holds. An output character with no
/// `Some` source gets `e..e`, where `e` is the end of the previous range, or 0.
#[must_use]
pub fn roman_skeleton_indexed(roman: &str, prov: &[Option<usize>]) -> (String, Vec<Range<usize>>) {
    let chars = skeletonize(roman, prov);
    let mut ranges = Vec::with_capacity(chars.len());
    let mut end = 0usize;
    for &(_, units) in &chars {
        let range = match units {
            Some((lo, hi)) => lo..hi.saturating_add(1),
            None => end..end,
        };
        end = range.end;
        ranges.push(range);
    }
    (to_string(&chars), ranges)
}

/// The six C7 steps over characters that carry provenance.
fn skeletonize(roman: &str, prov: &[Option<usize>]) -> Vec<Ch> {
    // Step 1: lowercase, then keep only `a`–`z`. A character's units are
    // those on its bytes; every character of its lowercase form inherits them.
    let mut s: Vec<Ch> = Vec::with_capacity(roman.len());
    for (start, c) in roman.char_indices() {
        let units = (start..start + c.len_utf8())
            .filter_map(|i| prov.get(i).copied().flatten())
            .fold(None, |acc, u| union(acc, Some((u, u))));
        s.extend(
            c.to_lowercase()
                .filter(char::is_ascii_lowercase)
                .map(|l| (l as u8, units)),
        );
    }

    // Step 2.
    for (from, to) in DIGRAPHS {
        s = replace_pass(&s, from, to);
    }
    // Step 3.
    for (from, to) in SINGLES {
        s = replace_pass(&s, from, to);
    }
    s.retain(|&(b, _)| b != b'h');
    // Step 4.
    for (from, to) in VOWELS {
        s = replace_pass(&s, from, to);
    }
    // Step 5: collapse each run of one repeated letter; the run's union.
    let mut collapsed: Vec<Ch> = Vec::with_capacity(s.len());
    for (b, units) in s {
        match collapsed.last_mut() {
            Some(last) if last.0 == b => last.1 = union(last.1, units),
            _ => collapsed.push((b, units)),
        }
    }
    // Step 6.
    replace_pass(&collapsed, b"ntr", b"nr")
}

fn to_string(chars: &[Ch]) -> String {
    chars.iter().map(|&(b, _)| char::from(b)).collect()
}

/// One left-to-right, non-overlapping pass replacing `from` with `to`. Every
/// emitted character takes the union of all matched characters (C7, CR-8);
/// for a single-character match that is just its own units.
fn replace_pass(s: &[Ch], from: &[u8], to: &[u8]) -> Vec<Ch> {
    let mut out = Vec::with_capacity(s.len() + s.len() / from.len().max(1));
    let mut i = 0;
    while i < s.len() {
        let matched = s
            .get(i..i + from.len())
            .filter(|w| w.iter().map(|&(b, _)| b).eq(from.iter().copied()));
        if let Some(window) = matched {
            let units = window.iter().fold(None, |acc, &(_, u)| union(acc, u));
            out.extend(to.iter().map(|&b| (b, units)));
            i += from.len();
        } else {
            out.push(s[i]);
            i += 1;
        }
    }
    out
}
