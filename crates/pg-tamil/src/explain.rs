//! `tamil_explain_match`: why one line matches one query.

use serde::Serialize;
use tamil_search::{
    Branch, Candidate, Evidence, MatchKind, QueryPlan, TermStats, Tier, Variant, VariantKind,
};

use crate::error::SqlError;
use crate::scalars::Positions;
use crate::trgm::word_distance_bp;
use crate::{RulesVersion, variant_text};

#[derive(Serialize)]
pub struct Explanation {
    matched: bool,
    accepted: bool,
    tier: Option<Tier>,
    match_kind: Option<MatchKind>,
    score: Option<u16>,
    accept_threshold: u16,
    spans: Vec<CharSpan>,
    evidence: Vec<Evidence>,
    penalties: Option<Penalties>,
}

/// A C4 SQL span: 1-based characters, end exclusive.
#[derive(Serialize)]
struct CharSpan {
    start: i32,
    end: i32,
    unit: &'static str,
}

/// What lowered an approximate score. Verified tiers have fixed scores.
#[derive(Serialize)]
struct Penalties {
    variant: String,
    variant_kind: VariantKind,
    variant_cost: u16,
    skeleton_distance_bp: u16,
}

/// The variant Branch C would retrieve the line with: the nearest, then the
/// first in plan order (C15).
fn nearest<'a>(plan: &'a QueryPlan, skeleton: &str) -> Option<(usize, u16, &'a Variant)> {
    if !plan.fuzzy_enabled {
        return None;
    }
    plan.skeleton_variants
        .iter()
        .enumerate()
        .map(|(i, v)| (i, word_distance_bp(&v.text, skeleton), v))
        .min_by_key(|&(i, distance, _)| (distance, i))
}

/// Ranks the single line exactly as search would, with no term statistics.
/// Aliases and matches that cross two lines need the database, so they are
/// not covered.
pub fn explain(line: &str, query: &str, v: RulesVersion) -> Result<Explanation, SqlError> {
    let plan = tamil_search::plan_query(query, v, &TermStats::empty())?;
    let keys = tamil_search::line_keys(line, v)?;
    let near = nearest(&plan, &keys.roman_skeleton);
    let candidate = Candidate {
        line_id: 1,
        song_id: 1,
        song_number: String::new(),
        line_no: 1,
        source_revision: 1,
        original_text: line.to_owned(),
        keys,
        branch: if near.is_some() { Branch::C } else { Branch::A },
        skeleton_distance_bp: near.map(|(_, distance, _)| distance),
        variant_index: near.map(|(i, _, _)| i),
        alias: None,
    };
    let ranking = tamil_search::rank(&plan, &[candidate]);
    let accepted = !ranking.results.is_empty();
    let hit = ranking
        .results
        .into_iter()
        .chain(ranking.suggestions)
        .next();
    let penalties = match (&hit, near) {
        (Some(h), Some((_, distance, variant))) if h.tier == Tier::Approximate => Some(Penalties {
            variant: variant_text(variant),
            variant_kind: variant.kind,
            variant_cost: variant.cost,
            skeleton_distance_bp: distance,
        }),
        _ => None,
    };
    let spans = hit.as_ref().map_or(&[][..], |h| &h.spans);
    let chars = Positions::new(line, spans.iter().flat_map(|s| [s.start, s.end]));
    Ok(Explanation {
        matched: hit.is_some(),
        accepted,
        tier: hit.as_ref().map(|h| h.tier),
        match_kind: hit.as_ref().map(|h| h.match_kind),
        score: hit.as_ref().map(|h| h.score),
        accept_threshold: plan.accept_threshold,
        spans: spans
            .iter()
            .map(|s| CharSpan {
                start: chars.at(s.start),
                end: chars.at(s.end),
                unit: "char",
            })
            .collect(),
        evidence: hit.map(|h| h.evidence).unwrap_or_default(),
        penalties,
    })
}
