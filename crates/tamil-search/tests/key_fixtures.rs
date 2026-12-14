//! Runs every case of the independent key fixtures `fixtures/keys/v1.jsonl`
//! (T3.0, C17) through `line_keys` (C9).

use tamil_search::{RulesVersion, line_keys};

fn field<'a>(case: &'a serde_json::Value, name: &str, id: &str) -> &'a str {
    case.get(name)
        .and_then(serde_json::Value::as_str)
        .unwrap_or_else(|| panic!("{id}: missing string field {name:?}"))
}

#[test]
fn every_key_fixture_matches_line_keys() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/keys/v1.jsonl");
    let text = std::fs::read_to_string(path).expect("read fixtures/keys/v1.jsonl");
    let mut cases = 0;
    let mut failures = Vec::new();
    for (n, raw) in text.lines().enumerate() {
        if raw.trim().is_empty() {
            continue;
        }
        let case: serde_json::Value = serde_json::from_str(raw)
            .unwrap_or_else(|e| panic!("line {}: invalid JSON: {e}", n + 1));
        let id = case
            .get("id")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_else(|| panic!("line {}: missing id", n + 1))
            .to_owned();
        let line = field(&case, "line", &id);
        let got = match line_keys(line, RulesVersion::V1) {
            Ok(k) => k,
            Err(e) => {
                failures.push(format!("{id}: line_keys failed: {e}"));
                continue;
            }
        };
        for (name, value) in [
            ("normalized", &got.normalized),
            ("compact_ascii", &got.compact_ascii),
            ("roman_key", &got.roman_key),
            ("roman_skeleton", &got.roman_skeleton),
        ] {
            let want = field(&case, name, &id);
            if value != want {
                failures.push(format!("{id}: {name}: got {value:?}, want {want:?}"));
            }
        }
        cases += 1;
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    // T3.0 requires at least 80 cases.
    assert!(cases >= 80, "only {cases} fixture cases");
}
