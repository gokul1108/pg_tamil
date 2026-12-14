//! T1.5: one runner over every file in `fixtures/unicode/` (C17).
//!
//! - `normalize.jsonl`: `normalize` text and `to_original_range` (C2);
//! - `letters.jsonl`: letters and diagnostics (C3);
//! - `tokens.jsonl`: native Token JSON (C4).
//!
//! Every case is checked; failures are collected and reported together, each
//! with the case `id` and `rule`. A file the runner does not know fails the
//! test, so no fixture is skipped silently.

use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde::de::DeserializeOwned;
use tamil_core::{Diagnostic, RulesVersion, UnitKind, letters, normalize, tamil_letters, tokenize};

const V1: RulesVersion = RulesVersion::V1;

fn fixture_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/unicode")
}

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Source {
    Oracle,
    Hand,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NormalizeCase {
    id: String,
    rule: String,
    #[allow(dead_code)]
    source: Source,
    input: String,
    normalized: String,
    ranges: Vec<RangePair>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RangePair {
    normalized: [usize; 2],
    original: [usize; 2],
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LettersCase {
    id: String,
    rule: String,
    #[allow(dead_code)]
    source: Source,
    input: String,
    letters: Vec<String>,
    diagnostics: Vec<ExpectedDiagnostic>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum ExpectedDiagnostic {
    StrayMark { byte_offset: usize },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TokensCase {
    id: String,
    rule: String,
    #[allow(dead_code)]
    source: Source,
    input: String,
    tokens: serde_json::Value,
}

/// Failures of one case, as lines of text. Empty means the case passed.
type Failures = Vec<String>;

fn check_normalize(c: &NormalizeCase) -> Failures {
    let mut f = Vec::new();
    let n = normalize(&c.input, V1);
    if n.text != c.normalized {
        f.push(format!(
            "text: got {:?}, expected {:?}",
            n.text, c.normalized
        ));
    }
    for r in &c.ranges {
        let [a, b] = r.normalized;
        let [oa, ob] = r.original;
        // C17 ranges are non-empty, on char boundaries of the normalized text.
        if !(a < b && b <= c.normalized.len())
            || !c.normalized.is_char_boundary(a)
            || !c.normalized.is_char_boundary(b)
        {
            f.push(format!("fixture range {a}..{b} is not a scalar range"));
            continue;
        }
        let got = n.map.to_original_range(a..b);
        if got != (oa..ob) {
            f.push(format!(
                "to_original_range({a}..{b}): got {got:?}, expected {oa}..{ob}"
            ));
        }
    }
    f
}

fn check_letters(c: &LettersCase) -> Failures {
    let mut f = Vec::new();
    // C17: the input is already normalized.
    let n = normalize(&c.input, V1);
    if n.text != c.input {
        f.push(format!(
            "input is not normalized: normalize gives {:?}",
            n.text
        ));
    }
    let got = tamil_letters(&c.input);
    if got != c.letters {
        f.push(format!("letters: got {got:?}, expected {:?}", c.letters));
    }
    let (units, diagnostics) = letters(&c.input);
    let unit_letters: Vec<&str> = units
        .iter()
        .filter(|u| u.kind == UnitKind::Letter)
        .map(|u| &c.input[u.range.clone()])
        .collect();
    if unit_letters != c.letters {
        f.push(format!(
            "letters() units: got {unit_letters:?}, expected {:?}",
            c.letters
        ));
    }
    let expected: Vec<Diagnostic> = c
        .diagnostics
        .iter()
        .map(|d| match *d {
            ExpectedDiagnostic::StrayMark { byte_offset } => Diagnostic::StrayMark { byte_offset },
        })
        .collect();
    if diagnostics != expected {
        f.push(format!(
            "diagnostics: got {diagnostics:?}, expected {expected:?}"
        ));
    }
    f
}

fn check_tokens(c: &TokensCase) -> Failures {
    let got = match serde_json::to_value(tokenize(&c.input, V1)) {
        Ok(v) => v,
        Err(e) => return vec![format!("tokens do not serialize: {e}")],
    };
    if got == c.tokens {
        Vec::new()
    } else {
        vec![format!("tokens: got {got}, expected {}", c.tokens)]
    }
}

/// Runs `check` over every line of `text`. Returns the number of cases and
/// appends each failure to `report`.
fn run_file<C: DeserializeOwned>(
    file: &str,
    text: &str,
    ids: &mut std::collections::BTreeSet<String>,
    report: &mut String,
    check: impl Fn(&C) -> Failures,
    id_rule: impl Fn(&C) -> (&str, &str),
) -> usize {
    let mut count = 0;
    for (n, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            let _ = writeln!(report, "{file}:{}: blank line", n + 1);
            continue;
        }
        let case: C = match serde_json::from_str(line) {
            Ok(c) => c,
            Err(e) => {
                let _ = writeln!(report, "{file}:{}: does not parse: {e}", n + 1);
                continue;
            }
        };
        count += 1;
        let (id, rule) = id_rule(&case);
        if !ids.insert(id.to_owned()) {
            let _ = writeln!(report, "{file}: duplicate id {id}");
        }
        for failure in check(&case) {
            let _ = writeln!(report, "{id} ({rule}): {failure}");
        }
    }
    count
}

#[test]
fn every_unicode_fixture_passes() {
    let dir = fixture_dir();
    let mut paths: Vec<PathBuf> = fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("cannot read {}: {e}", dir.display()))
        .map(|entry| entry.expect("directory entry").path())
        .collect();
    paths.sort();

    let mut ids = std::collections::BTreeSet::new();
    let mut report = String::new();
    let mut counts = Vec::new();
    for path in &paths {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_owned();
        let text = fs::read_to_string(path)
            .unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()));
        let count = match name.as_str() {
            "normalize.jsonl" => run_file(
                &name,
                &text,
                &mut ids,
                &mut report,
                check_normalize,
                |c: &NormalizeCase| (&c.id, &c.rule),
            ),
            "letters.jsonl" => run_file(
                &name,
                &text,
                &mut ids,
                &mut report,
                check_letters,
                |c: &LettersCase| (&c.id, &c.rule),
            ),
            "tokens.jsonl" => run_file(
                &name,
                &text,
                &mut ids,
                &mut report,
                check_tokens,
                |c: &TokensCase| (&c.id, &c.rule),
            ),
            _ => {
                let _ = writeln!(report, "{name}: no runner for this fixture file");
                0
            }
        };
        counts.push((name, count));
    }

    assert!(report.is_empty(), "unicode fixture failures:\n{report}");
    // Every known file is present and holds cases.
    let names: Vec<&str> = counts.iter().map(|(n, _)| n.as_str()).collect();
    assert_eq!(
        names,
        ["letters.jsonl", "normalize.jsonl", "tokens.jsonl"],
        "fixture files"
    );
    for (name, count) in &counts {
        assert!(*count > 0, "{name} has no cases");
    }
}
