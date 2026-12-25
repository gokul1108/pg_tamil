//! C17 compares the complete native ranking, including ordering and byte spans.
use serde::Deserialize;
use tamil_search::{Candidate, QueryPlan, Ranking, rank};

#[derive(Deserialize)]
struct Case {
    id: String,
    plan: QueryPlan,
    candidates: Vec<Candidate>,
    expect: Ranking,
}

#[test]
fn every_independent_ranking() {
    let mut count = 0;
    for line in include_str!("../../../fixtures/ranking/v1.jsonl").lines() {
        let case: Case = serde_json::from_str(line).unwrap();
        assert_eq!(
            rank(&case.plan, &case.candidates),
            case.expect,
            "{}",
            case.id
        );
        count += 1;
    }
    assert!(count >= 51);
}

// The plans hold weights, not song counts, so a changed rule could leave them behind unnoticed (CR-17).
#[test]
fn every_word_weight_follows_from_a_song_count() {
    for line in include_str!("../../../fixtures/ranking/v1.jsonl").lines() {
        let Case { id, plan, .. } = serde_json::from_str(line).unwrap();
        if id == "rank-020" {
            continue; // Impossible on purpose: it isolates the cap for a total weight of 0.
        }
        let n = plan.stats_song_count;
        for f in &plan.fragments {
            let possible = (0..=n).any(|df| {
                let idf = if n < 5 { 10_000 } else { 10_000 * (n - df) / n };
                u32::from(f.idf_bp) == idf && f.ubiquitous == (df >= 5 && 5 * df > n)
            });
            assert!(possible, "{id}: {} with N = {n}", f.skeleton);
        }
    }
}
