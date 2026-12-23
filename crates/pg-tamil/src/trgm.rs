//! `word_similarity` of `pg_trgm`, for one-word ASCII skeletons.
//!
//! Branch C orders lines by `variant <<-> roman_skeleton` (C15), and C10 turns
//! that distance into the similarity part of a score. `tamil_explain_match`
//! must report the same score, but an extension function cannot call
//! `pg_trgm` without depending on it and on the caller's `search_path`. This
//! is therefore a port of `calc_word_similarity` and `iterate_word_similarity`
//! (contrib/pg_trgm/trgm_op.c) without the strict and threshold modes. It
//! keeps the `float4` arithmetic so the rounding is the same. The test
//! `word_distance_matches_pg_trgm` compares the two on every supported major.
//!
//! `pg_trgm` is part of PostgreSQL, under the PostgreSQL Licence. Its notice
//! is in the NOTICE file at the repository root.

use std::collections::BTreeMap;

/// The trigrams of one word in order, padded like `pg_trgm`: two spaces
/// before and one after. An empty word has none.
fn trigrams(word: &str) -> Vec<[u8; 3]> {
    if word.is_empty() {
        return Vec::new();
    }
    let padded: Vec<u8> = b"  "
        .iter()
        .chain(word.as_bytes())
        .chain(b" ")
        .copied()
        .collect();
    padded.windows(3).map(|w| [w[0], w[1], w[2]]).collect()
}

/// Shared trigrams over the union, as `CALCSML` computes it.
#[allow(clippy::cast_precision_loss)]
fn similarity(shared: usize, needle: usize, window: usize) -> f32 {
    shared as f32 / (needle + window - shared) as f32
}

/// `word_similarity(needle, text)`: the best similarity between the trigrams
/// of `needle` and any continuous extent of the trigrams of `text`.
fn word_similarity(needle: &str, text: &str) -> f32 {
    // Give each distinct trigram an ID. IDs below `wanted` occur in `needle`.
    let mut ids: BTreeMap<[u8; 3], usize> = BTreeMap::new();
    for t in trigrams(needle) {
        let next = ids.len();
        ids.entry(t).or_insert(next);
    }
    let wanted = ids.len();
    let sequence: Vec<usize> = trigrams(text)
        .into_iter()
        .map(|t| {
            let next = ids.len();
            *ids.entry(t).or_insert(next)
        })
        .collect();

    // The window is [lower, i]. `last[id]` is the last position of a trigram
    // inside it.
    let mut last: Vec<Option<usize>> = vec![None; ids.len()];
    let (mut lower, mut distinct, mut shared) = (None, 0, 0);
    let mut best = 0.0_f32;
    for (i, &id) in sequence.iter().enumerate() {
        let found = id < wanted;
        if lower.is_some() || found {
            if last[id].is_none() {
                distinct += 1;
                shared += usize::from(found);
            }
            last[id] = Some(i);
        }
        if !found {
            continue;
        }
        let start = *lower.get_or_insert_with(|| {
            distinct = 1;
            i
        });

        // Raise the lower bound to wherever the similarity is greatest.
        let mut current = similarity(shared, wanted, distinct);
        let (mut new_lower, mut d, mut s) = (start, distinct, shared);
        for at in start..=i {
            let trial = similarity(s, wanted, d);
            if trial > current {
                current = trial;
                (new_lower, distinct, shared) = (at, d, s);
            }
            if last[sequence[at]] == Some(at) {
                d -= 1;
                s -= usize::from(sequence[at] < wanted);
            }
        }
        best = best.max(current);
        for at in start..new_lower {
            if last[sequence[at]] == Some(at) {
                last[sequence[at]] = None;
            }
        }
        lower = Some(new_lower);
    }
    best
}

/// `round(((needle <<-> text) * 10000)::numeric)::int`, as the C15 queries
/// compute `skeleton_distance_bp`.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
pub fn word_distance_bp(needle: &str, text: &str) -> u16 {
    // In 0..=10000, because the similarity is in 0..=1.
    (f64::from(1.0 - word_similarity(needle, text)) * 10_000.0).round() as u16
}
