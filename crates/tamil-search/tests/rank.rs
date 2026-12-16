//! Focused contract assertions over the independent T4.0 inputs.
use serde::Deserialize;
use tamil_search::ByteSpan;
use tamil_search::{
    Candidate, Evidence::*, MatchKind, QueryPlan, RankStatus, Ranking, RulesVersion, TermStats,
    Tier, plan_query, rank,
};

#[derive(Deserialize)]
struct Input {
    plan: QueryPlan,
    candidates: Vec<Candidate>,
}
fn input(id: usize) -> Input {
    let key = format!("rank-{id:03}");
    let line = include_str!("../../../fixtures/ranking/v1.jsonl")
        .lines()
        .find(|l| l.contains(&format!("\"{key}\"")))
        .unwrap();
    serde_json::from_str(line).unwrap()
}
fn run(id: usize) -> Ranking {
    let case = input(id);
    rank(&case.plan, &case.candidates)
}

#[test]
fn approximate_score_golden() {
    assert_eq!(run(7).results[0].score, 6873);
}
#[test]
fn approximate_span_golden() {
    assert_eq!(run(7).results[0].spans, [ByteSpan::from(0..55)]);
}
#[test]
fn compound_line_matches_split_query() {
    let mut c = input(7);
    c.candidates[0].skeleton_distance_bp = Some(0);
    let hit = &rank(&c.plan, &c.candidates).results[0];
    assert_eq!(hit.score, 6999); // only reachable with full coverage and order
    assert!(hit.evidence.contains(&OrderedTerms));
}
#[test]
fn single_token_query_order_is_full() {
    let hit = &run(9).results[0];
    assert_eq!(hit.score, 6999);
    assert!(!hit.evidence.contains(&OrderedTerms));
    assert_eq!(hit.spans, [ByteSpan::from(34..77)]);
}
#[test]
fn exact_beats_approximate() {
    let r = run(8);
    assert_eq!(r.results[0].tier, Tier::ExactOriginal);
    assert_eq!(r.results[5].tier, Tier::Approximate);
}
#[test]
fn verified_bonus_is_499_scaled() {
    for (i, base) in [9500, 9000, 8500, 8000, 7500].into_iter().enumerate() {
        assert_eq!(run(8).results[i].score, base + 499);
    }
}
#[test]
fn palli_tamil_prefers_exact_spelling() {
    let plan = plan_query("பள்ளி", RulesVersion::V1, &TermStats::empty()).unwrap();
    let r = rank(&plan, &input(18).candidates);
    assert_eq!(r.results[0].song_number, "S2");
    assert_eq!(r.results[0].tier, Tier::ExactOriginal);
}
#[test]
fn palli_latin_returns_both() {
    assert_eq!(
        run(18)
            .results
            .iter()
            .map(|r| r.song_number.as_str())
            .collect::<Vec<_>>(),
        ["S2", "S3"]
    );
}
#[test]
fn ubiquitous_term_alone_abstains() {
    let r = run(16);
    assert_eq!(r.status, RankStatus::NoConfidentMatch);
    assert_eq!(r.suggestions[0].score, 4999);
    assert_eq!(run(29).suggestions.len(), 3);
}
#[test]
fn rare_term_at_20_percent_not_capped() {
    assert_eq!(run(18).results[0].score, 6649);
}
#[test]
fn zero_total_idf_caps() {
    assert_eq!(run(20).suggestions[0].score, 4999);
}
#[test]
fn dedup_keeps_best_per_line() {
    assert_eq!(run(22).results.len(), 2);
    assert_eq!(run(24).results[0].spans, [ByteSpan::from(0..12)]);
    assert_eq!(run(25).results[0].spans, [ByteSpan::from(0..34)]);
}
#[test]
fn two_aliases_same_line_lower_alias_id_wins() {
    let r = run(26);
    assert_eq!(r.results[0].spans, [ByteSpan::from(0..33)]);
    assert_eq!(r.results[1].spans, [ByteSpan::from(34..55)]);
}
#[test]
fn ties_break_by_song_then_line() {
    assert_eq!(
        run(27)
            .results
            .iter()
            .map(|l| l.line_id)
            .collect::<Vec<_>>(),
        [2001, 2002, 2003, 1001]
    );
}
#[test]
fn short_query_needs_6500() {
    assert_eq!(run(14).results[0].score, 6500);
    assert_eq!(run(15).suggestions[0].score, 6499);
}
#[test]
fn cross_line_song_scores_7000_compact_6000_skeleton() {
    assert_eq!(run(31).songs[0].score, 7000);
    assert_eq!(run(32).songs[0].score, 6000);
}
#[test]
fn cross_line_requires_two_lines() {
    assert!(run(34).songs.is_empty());
}
#[test]
fn cross_line_all_ubiquitous_capped() {
    assert!(run(35).songs.is_empty());
    assert_eq!(run(35).status, RankStatus::NoConfidentMatch);
}
#[test]
fn song_only_success_status_ok() {
    let r = run(31);
    assert!(r.results.is_empty() && r.suggestions.is_empty());
    assert_eq!(r.status, RankStatus::Ok);
    assert_eq!(r.songs[0].supporting_line_nos, [1, 2]);
}
#[test]
fn cross_line_merges_with_line_result() {
    let r = run(36);
    assert_eq!(r.songs[0].match_kind, MatchKind::CrossLine);
    assert_eq!(r.songs[1].match_kind, MatchKind::Transliteration);
}
#[test]
fn evidence_table() {
    for (i, kind) in [
        LiteralSubstring,
        LiteralSubstring,
        CompactSubstring,
        GeminationVariant,
        ElisionVariant,
        ApprovedAlias,
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(run(i + 1).results[0].evidence, [kind]);
    }
    assert_eq!(
        run(7).results[0].evidence,
        [OrderedTerms, RomanSkeleton, TokenCoverage]
    );
    assert!(run(40).suggestions[0].evidence.contains(&RareTerm));
    assert!(!run(40).suggestions[1].evidence.contains(&RareTerm));
}
#[test]
fn elision_variant_weights_use_max_source_idf() {
    let mut case = input(39);
    let expected = rank(&case.plan, &case.candidates);
    assert_eq!(expected.results[0].score, 5004);
    assert!(expected.results[0].evidence.contains(&RareTerm));
    // CR-9: the second source can carry the larger weight on elision.
    let (head, tail) = case.plan.fragments.split_at_mut(1);
    std::mem::swap(&mut head[0].idf_bp, &mut tail[0].idf_bp);
    std::mem::swap(&mut head[0].ubiquitous, &mut tail[0].ubiquitous);
    assert_eq!(rank(&case.plan, &case.candidates), expected);
}
#[test]
fn invalid_alias_span_ignored() {
    assert_eq!(run(37), rank(&input(37).plan, &[]));
}
#[test]
fn compact_alias_on_mixed_query_not_alias_tier() {
    let r = run(38);
    assert_eq!(r.results.len(), 1);
    assert_eq!(r.results[0].line_id, 6002);
}
