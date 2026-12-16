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
    assert!(count >= 46);
}
