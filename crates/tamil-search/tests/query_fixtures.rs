//! Runs every case of the independent query fixtures `fixtures/queries/v1.jsonl`
//! (T3.0, C17) through `plan_query` (C8).
//!
//! `expect` is a partial native `QueryPlan`: arrays match exactly, in order,
//! and objects match as a subset. `expect_error` is a PascalCase C12 code.

use serde_json::Value;
use tamil_search::{AnalysisError, RulesVersion, TermStats, plan_query};

/// Checks that `got` matches `want` under the C17 rules, recording every
/// mismatch with its JSON path.
fn matches(path: &str, got: &Value, want: &Value, out: &mut Vec<String>) {
    match (got, want) {
        (Value::Object(g), Value::Object(w)) => {
            for (k, wv) in w {
                let p = format!("{path}.{k}");
                match g.get(k) {
                    Some(gv) => matches(&p, gv, wv, out),
                    None => out.push(format!("{p}: missing")),
                }
            }
        }
        (Value::Array(g), Value::Array(w)) => {
            if g.len() != w.len() {
                out.push(format!(
                    "{path}: length {} != {}\n    got  {got}\n    want {want}",
                    g.len(),
                    w.len()
                ));
                return;
            }
            for (i, (gv, wv)) in g.iter().zip(w).enumerate() {
                matches(&format!("{path}[{i}]"), gv, wv, out);
            }
        }
        _ => {
            if got != want {
                out.push(format!("{path}: got {got}, want {want}"));
            }
        }
    }
}

/// The C12 code of an error, as serialized.
fn code(e: &AnalysisError) -> String {
    serde_json::to_value(e)
        .ok()
        .and_then(|v| v.get("code").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_default()
}

#[test]
fn every_query_fixture_matches_plan_query() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../fixtures/queries/v1.jsonl"
    );
    let text = std::fs::read_to_string(path).expect("read fixtures/queries/v1.jsonl");
    let mut cases = 0;
    let mut failures = Vec::new();
    for (n, raw) in text.lines().enumerate() {
        if raw.trim().is_empty() {
            continue;
        }
        let case: Value = serde_json::from_str(raw)
            .unwrap_or_else(|e| panic!("line {}: invalid JSON: {e}", n + 1));
        let id = case
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_else(|| panic!("line {}: missing id", n + 1))
            .to_owned();
        let query = case
            .get("query")
            .and_then(Value::as_str)
            .unwrap_or_else(|| panic!("{id}: missing query"));
        let stats: TermStats = serde_json::from_value(
            case.get("stats")
                .cloned()
                .unwrap_or_else(|| panic!("{id}: missing stats")),
        )
        .unwrap_or_else(|e| panic!("{id}: invalid stats: {e}"));
        let got = plan_query(query, RulesVersion::V1, &stats);
        match (case.get("expect"), case.get("expect_error")) {
            (Some(want), None) => match got {
                Ok(plan) => {
                    let got = serde_json::to_value(&plan).expect("serialize plan");
                    let mut out = Vec::new();
                    matches("plan", &got, want, &mut out);
                    failures.extend(out.into_iter().map(|m| format!("{id}: {m}")));
                }
                Err(e) => failures.push(format!("{id}: unexpected error {e:?}")),
            },
            (None, Some(want)) => {
                let want = want
                    .as_str()
                    .unwrap_or_else(|| panic!("{id}: expect_error is not a string"));
                match got {
                    Err(e) if code(&e) == want => {}
                    other => failures.push(format!("{id}: got {other:?}, want error {want}")),
                }
            }
            _ => panic!("{id}: needs exactly one of expect and expect_error"),
        }
        cases += 1;
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    // T3.0 requires at least 30 cases.
    assert!(cases >= 30, "only {cases} fixture cases");
}
