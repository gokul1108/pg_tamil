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
            previous_end = None;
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
    if ubiquitous || total == 0 {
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
