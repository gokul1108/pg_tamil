//! C10 approximate token matching and highlights.
use crate::{
    ByteSpan, Candidate, Evidence, QueryPlan, RulesVersion, Variant, roman_key_indexed,
    roman_skeleton_indexed,
};
use std::ops::Range;
use tamil_core::{letters, normalize, tokenize_normalized};

/// Sellers' substring distance in one column of memory. Each cell keeps
/// (distance, earliest start) so that tied edit paths have a stable origin.
/// A used byte starts a fresh column, forbidding any overlapping interval.
fn find(pattern: &[u8], text: &[u8], used: &[bool], from: usize) -> Option<Range<usize>> {
    let n = pattern.len();
    if n == 0 || n - n / 4 > text.len().saturating_sub(from) {
        return None;
    }
    let mut col: Vec<_> = (0..=n).map(|i| (i, from)).collect();
    let mut best = None;
    for (pos, &byte) in text.iter().enumerate().skip(from) {
        let end = pos + 1;
        if used[pos] {
            for (i, cell) in col.iter_mut().enumerate() {
                *cell = (i, end);
            }
            continue;
        }
        let mut diagonal = col[0];
        col[0] = (0, end);
        for (i, &p) in pattern.iter().enumerate() {
            let above = col[i];
            let left = col[i + 1];
            col[i + 1] = (diagonal.0 + usize::from(byte != p), diagonal.1)
                .min((above.0 + 1, above.1))
                .min((left.0 + 1, left.1));
            diagonal = left;
        }
        let (edits, start) = col[n];
        if edits == 0 {
            return Some(start..end);
        }
        if edits <= n / 4 {
            let hit = (edits, start, end);
            best = Some(best.map_or(hit, |prev| hit.min(prev)));
        }
    }
    best.map(|(_, a, b)| a..b)
}

/// One adjacent swap, only when the other term supplies exact evidence.
/// Avoid expanding SQL variants or relaxing the edit budget for every token.
fn swapped(pattern: &[u8], text: &[u8], used: &[bool]) -> Option<Range<usize>> {
    if !(4..=32).contains(&pattern.len()) {
        return None;
    }
    let start = text
        .windows(pattern.len())
        .enumerate()
        .find_map(|(i, window)| {
            let j = window.iter().zip(pattern).position(|(a, b)| a != b)?;
            (j + 1 < pattern.len()
                && window[j] == pattern[j + 1]
                && window[j + 1] == pattern[j]
                && window[j + 2..] == pattern[j + 2..]
                && !used[i..i + pattern.len()].contains(&true))
            .then_some(i)
        })?;
    Some(start..start + pattern.len())
}

// Swap before folding so that a broken digraph or vowel pair can be repaired.
fn repaired_swap(raw: &str, mut matches: impl FnMut(&str) -> bool) -> bool {
    if !raw.is_ascii() || !(4..=24).contains(&raw.len()) {
        return false;
    }
    let mut bytes = raw.as_bytes().to_vec();
    (1..bytes.len()).any(|i| {
        if bytes[i - 1] == bytes[i] {
            return false;
        }
        bytes.swap(i - 1, i);
        let yes = std::str::from_utf8(&bytes).is_ok_and(|s| matches(&crate::roman_skeleton(s)));
        bytes.swap(i - 1, i);
        yes
    })
}

/// A single joined Latin token has no independent second query token.
/// Require an exact repaired prefix spanning two source words instead.
fn joined_swap(variant: &Variant, candidate: &Candidate) -> Option<Range<usize>> {
    let [token] = variant.tokens.as_slice() else {
        return None;
    };
    if variant.cost != 0 || token.compact.is_some() || token.skeleton.len() < 10 {
        return None;
    }
    let mut words = candidate.keys.roman_key.split_whitespace();
    let (left, right) = (words.next()?, words.next()?);
    let first = crate::roman_skeleton(left).len();
    if first < 3 || first + 3 > token.text.len() {
        return None;
    }
    let mut end = None;
    repaired_swap(&token.text, |key| {
        if key.len() < 10 || key.len() < first + 3 {
            return false;
        }
        let source = &candidate.keys.roman_skeleton;
        if source.starts_with(key) {
            end = Some(key.len());
        } else if source.starts_with(&key[..key.len() - 1]) {
            // A final digraph or ntr fold can change when the user stops
            // inside the second word. Verify against the actual prefix.
            end = right.char_indices().skip(1).take(24).find_map(|(i, _)| {
                (crate::roman_skeleton(&format!("{left} {}", &right[..i])) == key)
                    .then_some(key.len() - 1)
            });
        }
        end.is_some()
    });
    end.map(|len| 0..len)
}

/// The stored skeleton folds across spaces, so an ending consonant can
/// also be the next term's initial. Verify the original two words before
/// folding. This also handles a swap that broke a digraph (e.g. "th").
fn word_pair(variant: &Variant, roman: &str) -> Option<Range<usize>> {
    let [a, b] = variant.tokens.as_slice() else {
        return None;
    };
    if a.compact.is_some() || b.compact.is_some() || a.skeleton.len() < 4 || b.skeleton.len() < 3 {
        return None;
    }
    let mut words = roman.split_whitespace();
    let (left, right) = (words.next()?, words.next()?);
    let sa = crate::roman_skeleton(left);
    let sb = crate::roman_skeleton(right);
    let repair = |raw: &str, sk: &str, expected: &str| {
        if !raw.is_ascii() || !sk.is_ascii() || !(4..=24).contains(&raw.len()) {
            return false;
        }
        // A single dropped letter with a matching neighbouring word.
        if expected.is_ascii() && sk.len() >= 4 && sk.len() + 1 == expected.len() {
            let skip = sk
                .bytes()
                .zip(expected.bytes())
                .take_while(|(a, b)| a == b)
                .count();
            if sk[skip..] == expected[skip + 1..] {
                return true;
            }
        }
        // Dropping the consonant between two identical vowels collapses
        // the vowel pair as well (e.g. "pala" -> "paa" -> "pa").
        if sk.len() + 2 == expected.len() && expected.is_ascii() {
            let bytes = expected.as_bytes();
            if (1..bytes.len() - 1).any(|i| {
                b"aeiou".contains(&bytes[i - 1])
                    && bytes[i - 1] == bytes[i + 1]
                    && !b"aeiou".contains(&bytes[i])
                    && sk[..i] == expected[..i]
                    && sk[i..] == expected[i + 2..]
            }) {
                return true;
            }
        }
        if sk.len() == expected.len()
            && swapped(
                sk.as_bytes(),
                expected.as_bytes(),
                &vec![false; expected.len()],
            )
            .is_some()
        {
            return true;
        }
        repaired_swap(raw, |s| s == expected)
    };
    if (b.skeleton == sb && (a.skeleton == sa || repair(&a.text, &a.skeleton, &sa)))
        || (a.skeleton == sa && repair(&b.text, &b.skeleton, &sb))
    {
        return Some(0..crate::roman_skeleton(&format!("{left} {right}")).len());
    }
    None
}

/// Expand skeleton hits to the original C4 tokens. C7 may assign one
/// character to units on both sides of a token boundary (CR-8).
fn highlights(line: &str, hits: &[Range<usize>], version: RulesVersion) -> Vec<ByteSpan> {
    let normalized = normalize(line, version);
    let (roman, units) = roman_key_indexed(&normalized.text);
    let (_, provenance) = roman_skeleton_indexed(&roman, &units);
    let (letters, _) = letters(&normalized.text);
    let mut touched = vec![false; letters.len()];
    for hit in hits {
        // C10 takes one enclosing interval per match. A token between
        // matches is distinct from one absorbed inside a single match.
        let units = provenance
            .get(hit.clone())
            .unwrap_or_default()
            .iter()
            .filter(|range| !range.is_empty())
            .cloned()
            .reduce(|a, b| a.start.min(b.start)..a.end.max(b.end));
        if let Some(slice) = units.and_then(|range| touched.get_mut(range)) {
            slice.fill(true);
        }
    }
    let mut spans: Vec<ByteSpan> = Vec::new();
    let mut cursor = 0;
    for (token, bytes) in tokenize_normalized(&normalized) {
        let mut matched = false;
        while cursor < letters.len() && letters[cursor].range.start < bytes.end {
            matched |= touched[cursor] && letters[cursor].range.end > bytes.start;
            cursor += 1;
        }
        if !matched {
            continue;
        }
        if let Some(last) = spans.last_mut()
            && (last.end >= token.start
                || line
                    .get(last.end..token.start)
                    .is_some_and(|s| s.trim().is_empty()))
        {
            last.end = last.end.max(token.end);
        } else {
            spans.push((token.start..token.end).into());
        }
    }
    spans
}

pub(crate) struct Approx {
    pub score: u16,
    pub spans: Vec<ByteSpan>,
    pub evidence: Vec<Evidence>,
}

pub(crate) fn score(plan: &QueryPlan, candidate: &Candidate, variant: &Variant) -> Option<Approx> {
    let version = RulesVersion::try_from(plan.rules_version).ok()?;
    let distance = candidate.skeleton_distance_bp?;
    let text = candidate.keys.roman_skeleton.as_bytes();
    let mut used = vec![false; text.len()];
    let mut hits = Vec::new();
    let mut cursor = 0;
    let mut previous_end = None;
    let (mut n, mut pairs, mut total, mut covered) = (0u64, 0u64, 0u64, 0u64);
    let mut ubiquitous = true;
    let mut rare = false;
    let mut exact_tokens = 0;
    let mut short_tamil_edit = false;
    let mut missing = None;
    for token in variant.tokens.iter().filter(|t| !t.skeleton.is_empty()) {
        let fragments = plan.fragments.get(token.source_tokens.clone())?;
        let weight = fragments.iter().map(|f| u64::from(f.idf_bp)).max()?;
        total += weight;
        n += 1;
        let pattern = token.skeleton.as_bytes();
        let found = find(pattern, text, &used, cursor).or_else(|| {
            if cursor > 0 {
                find(pattern, text, &used, 0)
            } else {
                None
            }
        });
        if let Some(hit) = found {
            if &text[hit.clone()] == pattern {
                exact_tokens += 1;
            } else if plan.tamil_only
                && pattern.len() <= 4
                && !token
                    .compact
                    .as_ref()
                    .is_some_and(|key| candidate.keys.compact_ascii.contains(key))
            {
                short_tamil_edit = true;
            }
            covered += weight;
            ubiquitous &= fragments.iter().all(|f| f.ubiquitous);
            rare |= weight >= 9000;
            if previous_end.is_some_and(|end| end <= hit.start) {
                pairs += 1;
            }
            used[hit.clone()].fill(true);
            cursor = hit.end;
            previous_end = Some(hit.end);
            hits.push(hit);
        } else {
            missing = Some((n, token));
            previous_end = None;
        }
    }
    // Finish ordinary matching first so a speculative swap can never
    // take a span away from the other token's exact match.
    if variant.tokens.len() == 2
        && n == 2
        && exact_tokens == 1
        && let Some((index, token)) = missing
        && token.compact.is_none()
        && let Some(hit) = swapped(token.skeleton.as_bytes(), text, &used)
    {
        hits.insert(index as usize - 1, hit);
        pairs = u64::from(hits[0].end <= hits[1].start);
        covered = total;
        ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
        rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
    }
    if n == 1
        && hits.is_empty()
        && let Some(hit) = joined_swap(variant, candidate)
    {
        hits.push(hit);
        covered = total;
        ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
        rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
    }
    // Folding the whole string can collapse repeated sounds at word
    // boundaries. Only use the combined alignment with a strong trigram
    // match, and highlight the interval we actually verified.
    if n == 2 && (pairs == 0 || exact_tokens == 0) {
        let pair = word_pair(variant, &candidate.keys.roman_key);
        if pair.is_some() {
            exact_tokens = 1;
        }
        let combined = pair.or_else(|| {
            if hits.len() >= 2
                || distance > 3500
                || variant.text.len() < 8
                || variant.tokens.iter().any(|t| t.skeleton.len() < 3)
            {
                return None;
            }
            let hit = find(variant.text.as_bytes(), text, &vec![false; text.len()], 0)?;
            // A strong trigram distance can come entirely from the first
            // token. Require distinct, ordered evidence for both terms.
            let [left, right] = variant.tokens.as_slice() else {
                return None;
            };
            let (a, b) = (left.skeleton.as_bytes(), right.skeleton.as_bytes());
            if hit.len() <= a.len().max(b.len()) || hit.len() < 6 {
                return None;
            }
            // Estimate the token boundary in the folded span proportionally.
            // The second term may not borrow a trigram from the first one.
            let split = ((hit.len() * a.len() + (a.len() + b.len()) / 2) / (a.len() + b.len()))
                .clamp(3, hit.len() - 3);
            let (x, y) = text[hit.clone()].split_at(split);
            let anchored =
                |part: &[u8], term: &[u8]| part.windows(3).any(|w| term.windows(3).any(|v| v == w));
            if !anchored(x, a) || !anchored(y, b) {
                return None;
            }
            Some(hit)
        });
        if let Some(hit) = combined {
            hits = vec![hit];
            covered = total;
            pairs = 1;
            ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
            rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
        }
    }
    if hits.is_empty() {
        return None;
    }
    let cov = (covered * 10_000).checked_div(total).unwrap_or(0);
    let ord = if n == 1 {
        10_000
    } else {
        pairs * 10_000 / (n - 1)
    };
    let sim = 10_000u64.saturating_sub(u64::from(distance));
    let cost = (u64::from(variant.cost) * 10).min(10_000);
    let raw = (4500 * cov + 2000 * ord + 2500 * sim + 1000 * (10_000 - cost)) / 10_000;
    let mut score = u16::try_from(raw * 6999 / 10_000).ok()?;
    // Prefer an exact opening prefix for partial Latin input, without
    // elevating rejected matches or outranking a verified match.
    if !plan.tamil_only
        && candidate.line_no == 1
        && n <= 2
        && (variant.cost == 0 || n == 1)
        && plan.original.trim().chars().count() >= 7
        && score >= plan.accept_threshold
        && text.starts_with(variant.text.as_bytes())
    {
        score = score
            .saturating_add(450 - variant.cost.min(300) / 3)
            .min(6999);
    }
    // Avoid accepting two unrelated approximate fragments. Tamil input
    // has an additional lossless representation to corroborate the match.
    let weak = if plan.tamil_only && distance > 0 {
        !plan.fragments.iter().any(|f| {
            f.compact
                .as_ref()
                .is_some_and(|c| c.len() >= 3 && candidate.keys.compact_ascii.contains(c))
        }) && !candidate.keys.roman_skeleton.contains(&variant.text)
            && !(exact_tokens > 0
                && variant.tokens.iter().any(|t| {
                    !t.skeleton.is_empty() && candidate.keys.roman_skeleton.starts_with(&t.skeleton)
                }))
    } else {
        n >= 2 && exact_tokens == 0 && distance > 5500
    };
    if ubiquitous || total == 0 || weak || (short_tamil_edit && distance > 3000 && n >= 2) {
        score = score.min(plan.accept_threshold.saturating_sub(1));
    }
    let mut evidence = Vec::new();
    if n >= 2 && ord == 10_000 {
        evidence.push(Evidence::OrderedTerms);
    }
    evidence.extend([Evidence::RomanSkeleton, Evidence::TokenCoverage]);
    if plan.stats_song_count > 0 && rare {
        evidence.push(Evidence::RareTerm);
    }
    Some(Approx {
        score,
        evidence,
        spans: highlights(&candidate.original_text, &hits, version),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chooses_least_distance_then_start_then_end() {
        assert_eq!(find(b"abcd", b"abxdabcdabcd", &[false; 12], 0), Some(4..8));
        // Both "abc" and "abcz" cost 1. The shorter end wins.
        assert_eq!(find(b"abcd", b"abcz", &[false; 4], 0), Some(0..3));
        assert_eq!(
            find(
                b"abcd",
                b"abcdabxd",
                &[false, false, true, false, false, false, false, false],
                0
            ),
            Some(4..8)
        );
    }

    // Independent Levenshtein recurrence with a small edit budget. Try
    // every nonempty interval to check cursor, overlap and tie behaviour.
    fn distance(a: &[u8], b: &[u8], budget: usize) -> usize {
        if a.is_empty() || b.is_empty() {
            return a.len() + b.len();
        }
        if a[0] == b[0] {
            return distance(&a[1..], &b[1..], budget);
        }
        if budget == 0 {
            return 1;
        }
        1 + distance(&a[1..], b, budget - 1)
            .min(distance(a, &b[1..], budget - 1))
            .min(distance(&a[1..], &b[1..], budget - 1))
    }

    proptest::proptest! {
        #[test]
        fn matches_exhaustive_search(pattern in "[akp]{1,10}", line in "[akp]{1,16}",
                                     mask in proptest::num::u16::ANY, from in 0usize..16) {
            let used: Vec<_> = (0..line.len()).map(|i| mask & (1 << i) != 0).collect();
            let budget = pattern.len()/4;
            let mut expected = None;
            for start in from..line.len() {
                for end in start+1..=line.len() {
                    if used[end-1] {break;}
                    let d = distance(pattern.as_bytes(), &line.as_bytes()[start..end], budget);
                    let hit = (d,start,end);
                    if d <= budget && expected.is_none_or(|prev| hit < prev) {expected=Some(hit);}
                }
            }
            proptest::prop_assert_eq!(find(pattern.as_bytes(),line.as_bytes(),&used,from),
                expected.map(|(_,a,b)|a..b));
        }
    }
}

#[cfg(test)]
mod swap_tests {
    use super::*;

    #[test]
    fn only_one_adjacent_swap_in_an_unused_interval() {
        let mut used = [false; 8];
        assert_eq!(swapped(b"maru", b"xxmrauxx", &used), Some(2..6));
        used[3] = true;
        assert_eq!(swapped(b"maru", b"xxmrauxx", &used), None);
        assert_eq!(swapped(b"maru", b"muraxxxx", &[false; 8]), None);
        assert_eq!(swapped(b"maru", b"amurxxxx", &[false; 8]), None);
    }
}
