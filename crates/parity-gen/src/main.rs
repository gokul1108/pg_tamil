//! Parity generator (T2.2, T3.7, T4.3; C17 "Parity output").
//!
//! `cargo run -p parity-gen -- [--pgrx] <fixtures root> <out dir>`
//!
//! Walks the fixtures root and processes every subdirectory it has a handler
//! for; it prints the name of each one it skips. For every fixture file of a
//! handled directory it writes `<out dir>/<dir>/<file>`: one canonical JSON
//! result per input case, in input order. A result is the C12 envelope that
//! the WASM export returns, `{"ok":true,"value":…}` or
//! `{"ok":false,"error":{"code":…}}`, in boundary JSON: every span is
//! converted to UTF-16 with `tamil_core::span` (C4, C18).
//!
//! With `--pgrx` the cases run through the SQL functions of the server in
//! `PG_TAMIL_PGRX_URL` instead (T6.3). See [`pgrx`].
//!
//! `bindings/wasm/test/parity.test.ts` writes the same tree for the WASM
//! adapter and compares the two byte for byte. Adding a fixture directory
//! means adding a [`Handler`] to [`HANDLERS`] here and the
//! matching entry to `HANDLERS` in that test.

mod pgrx;

use std::fs;
use std::path::Path;
use std::process::ExitCode;

use postgres::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tamil_core::{AnalysisError, RulesVersion, span};
use tamil_search::{Candidate, QueryPlan, TermStats};

/// Runs one fixture case and returns its result, already in boundary JSON.
type CaseFn = fn(&Value) -> Result<Value, String>;

/// A fixture subdirectory and the files in it that parity covers.
struct Handler {
    dir: &'static str,
    /// File name, native case and SQL case.
    files: &'static [(&'static str, CaseFn, pgrx::CaseFn)],
}

/// Every fixture subdirectory parity covers. Must match `HANDLERS` in
/// `bindings/wasm/test/parity.test.ts`.
const HANDLERS: &[Handler] = &[
    Handler {
        dir: "keys",
        files: &[("v1.jsonl", keys_case, pgrx::keys_case)],
    },
    Handler {
        dir: "queries",
        files: &[("v1.jsonl", queries_case, pgrx::queries_case)],
    },
    Handler {
        dir: "ranking",
        files: &[("v1.jsonl", ranking_case, pgrx::ranking_case)],
    },
    Handler {
        dir: "unicode",
        files: &[
            ("normalize.jsonl", normalize_case, pgrx::normalize_case),
            ("letters.jsonl", letters_case, pgrx::letters_case),
            ("tokens.jsonl", tokens_case, pgrx::tokens_case),
        ],
    },
];

/// Rules version used for every parity case (C1).
const V1: RulesVersion = RulesVersion::V1;

fn main() -> ExitCode {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let use_pgrx = args.first().is_some_and(|a| a == "--pgrx");
    if use_pgrx {
        args.remove(0);
    }
    let [fixtures, out] = args.as_slice() else {
        eprintln!("usage: parity-gen [--pgrx] <fixtures root> <out dir>");
        return ExitCode::from(2);
    };
    // The URL holds a password, so it never travels as an argument.
    let client = use_pgrx.then(|| {
        std::env::var("PG_TAMIL_PGRX_URL")
            .map_err(|_| "--pgrx needs PG_TAMIL_PGRX_URL".to_owned())
            .and_then(|url| pgrx::connect(&url))
    });
    let result = client
        .transpose()
        .and_then(|mut db| run(Path::new(fixtures), Path::new(out), db.as_mut()));
    match result {
        Ok(n) => {
            println!("parity-gen: wrote {n} files to {out}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("parity-gen: {e}");
            ExitCode::FAILURE
        }
    }
}

/// The real path of `p`: `..` is refused, the deepest existing ancestor is
/// canonicalized (resolving symlinks) and the rest is appended, so `p` need
/// not exist yet.
fn real_path(p: &Path) -> Result<std::path::PathBuf, String> {
    if p.components().any(|c| c == std::path::Component::ParentDir) {
        return Err(format!("refusing path {}: it contains ..", p.display()));
    }
    let abs = std::path::absolute(p).map_err(|e| format!("{}: {e}", p.display()))?;
    let mut base = abs.as_path();
    let mut rest = Vec::new();
    while !base.exists() {
        let (Some(parent), Some(name)) = (base.parent(), base.file_name()) else {
            break;
        };
        rest.push(name.to_owned());
        base = parent;
    }
    let mut real = fs::canonicalize(base).map_err(|e| format!("{}: {e}", base.display()))?;
    real.extend(rest.iter().rev());
    Ok(real)
}

/// Refuses an output directory that is not generated output: it must lie
/// under a `target` directory and must neither contain nor sit inside the
/// fixtures root, because [`run`] deletes it recursively. Both paths are
/// compared as real paths, so `..` and symlinked parents cannot hide an
/// overlap.
fn check_out_dir(fixtures: &Path, out: &Path) -> Result<(), String> {
    let (fixtures_abs, out_abs) = (real_path(fixtures)?, real_path(out)?);
    if out_abs.starts_with(&fixtures_abs) || fixtures_abs.starts_with(&out_abs) {
        return Err(format!(
            "refusing out dir {}: it overlaps the fixtures root {}",
            out.display(),
            fixtures.display()
        ));
    }
    if !out_abs.components().any(|c| c.as_os_str() == "target") {
        return Err(format!(
            "refusing out dir {}: it must be under a target directory",
            out.display()
        ));
    }
    Ok(())
}

/// Writes the parity tree for `fixtures` into `out` (replacing whatever was
/// there, so no stale file survives) and returns the number of files written.
fn run(fixtures: &Path, out: &Path, mut db: Option<&mut Client>) -> Result<usize, String> {
    check_out_dir(fixtures, out)?;
    let mut dirs = Vec::new();
    for entry in fs::read_dir(fixtures).map_err(|e| format!("{}: {e}", fixtures.display()))? {
        let entry = entry.map_err(|e| format!("{}: {e}", fixtures.display()))?;
        if entry.path().is_dir() {
            dirs.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    dirs.sort();
    if let Some(h) = HANDLERS.iter().find(|h| !dirs.iter().any(|d| d == h.dir)) {
        return Err(format!(
            "fixture directory {} is missing from {}",
            h.dir,
            fixtures.display()
        ));
    }

    if out.exists() {
        fs::remove_dir_all(out).map_err(|e| format!("{}: {e}", out.display()))?;
    }
    let mut written = 0;
    for dir in &dirs {
        let Some(handler) = HANDLERS.iter().find(|h| h.dir == dir) else {
            println!("parity-gen: skipped {dir} (no handler)");
            continue;
        };
        let src_dir = fixtures.join(dir);
        for entry in fs::read_dir(&src_dir).map_err(|e| format!("{}: {e}", src_dir.display()))? {
            let name = entry
                .map_err(|e| format!("{}: {e}", src_dir.display()))?
                .file_name()
                .to_string_lossy()
                .into_owned();
            if name.ends_with(".jsonl") && !handler.files.iter().any(|(f, _, _)| *f == name) {
                return Err(format!("{dir}/{name} has no parity handler"));
            }
        }
        let out_dir = out.join(dir);
        fs::create_dir_all(&out_dir).map_err(|e| format!("{}: {e}", out_dir.display()))?;
        for (file, native, sql) in handler.files {
            let src = fixtures.join(dir).join(file);
            let text = fs::read_to_string(&src).map_err(|e| format!("{}: {e}", src.display()))?;
            let body = match db.as_deref_mut() {
                Some(db) => render_file(&text, |c| sql(db, c)),
                None => render_file(&text, native),
            }
            .map_err(|e| format!("{}: {e}", src.display()))?;
            let dst = out_dir.join(file);
            fs::write(&dst, body).map_err(|e| format!("{}: {e}", dst.display()))?;
            written += 1;
        }
    }
    Ok(written)
}

/// Runs every case of a JSONL fixture file and returns one canonical line per
/// case. Lines are split on LF and empty lines are skipped, exactly as the
/// WASM side does. A file with no case is an error, so parity can never pass
/// on empty output.
fn render_file(
    text: &str,
    mut case: impl FnMut(&Value) -> Result<Value, String>,
) -> Result<String, String> {
    let mut body = String::new();
    let mut cases = 0;
    for (i, line) in text.split('\n').filter(|l| !l.is_empty()).enumerate() {
        let c: Value = serde_json::from_str(line).map_err(|e| format!("case {}: {e}", i + 1))?;
        let result = case(&c).map_err(|e| format!("case {}: {e}", case_id(&c)))?;
        canonical(&result, &mut body)?;
        body.push('\n');
        cases += 1;
    }
    if cases == 0 {
        return Err("fixture file has no cases".to_owned());
    }
    Ok(body)
}

fn case_id(c: &Value) -> String {
    match c.get("id") {
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string(),
        None => "?".to_owned(),
    }
}

fn str_field<'a>(c: &'a Value, name: &str) -> Result<&'a str, String> {
    c.get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("case has no string {name}"))
}

fn input(c: &Value) -> Result<&str, String> {
    str_field(c, "input")
}

/// The C12 envelope, as the WASM exports return it.
fn envelope<T: Serialize>(result: Result<T, AnalysisError>) -> Result<Value, String> {
    let mut m = Map::new();
    match result {
        Ok(value) => {
            m.insert("ok".to_owned(), Value::Bool(true));
            m.insert("value".to_owned(), to_value(&value)?);
        }
        Err(error) => {
            m.insert("ok".to_owned(), Value::Bool(false));
            m.insert("error".to_owned(), to_value(&error)?);
        }
    }
    Ok(Value::Object(m))
}

fn to_value<T: Serialize>(v: &T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

/// A boundary span: `{start, end, unit: "utf16"}` against `text` (C4).
fn utf16_span(text: &str, start: usize, end: usize) -> Value {
    let mut m = Map::new();
    m.insert("start".to_owned(), span::bytes_to_utf16(text, start).into());
    m.insert("end".to_owned(), span::bytes_to_utf16(text, end).into());
    m.insert("unit".to_owned(), "utf16".into());
    Value::Object(m)
}

// ---- unicode ----

/// C2: the normalized text.
fn normalize_case(c: &Value) -> Result<Value, String> {
    let text = tamil_core::normalize(input(c)?, V1).text;
    envelope::<String>(Ok(text))
}

/// C3: the texts of the `Letter` units. The fixture input is already
/// normalized, and `letters` does not normalize it again.
fn letters_case(c: &Value) -> Result<Value, String> {
    envelope::<Vec<&str>>(Ok(tamil_core::tamil_letters(input(c)?)))
}

/// C4: tokens with UTF-16 spans into the original input. Overlapping spans
/// (CR-9) pass through unchanged.
fn tokens_case(c: &Value) -> Result<Value, String> {
    let original = input(c)?;
    let mut tokens = Vec::new();
    for t in tamil_core::tokenize(original, V1) {
        let mut m = Map::new();
        m.insert("text".to_owned(), t.text.into());
        m.insert("script".to_owned(), to_value(&t.script)?);
        m.insert("span".to_owned(), utf16_span(original, t.start, t.end));
        tokens.push(Value::Object(m));
    }
    envelope::<Vec<Value>>(Ok(tokens))
}

// ---- keys & queries ----

/// C9: document keys of `line`.
fn keys_case(c: &Value) -> Result<Value, String> {
    let line = str_field(c, "line")?;
    envelope(tamil_search::line_keys(line, V1))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireStats {
    song_count: u32,
    terms: Vec<(String, u32)>,
}

/// C8: query plan of `query` and `stats`, with UTF-16 token spans into `original` (C18).
fn queries_case(c: &Value) -> Result<Value, String> {
    let query = str_field(c, "query")?;
    let stats_val = c
        .get("stats")
        .ok_or_else(|| "case has no stats".to_owned())?;
    if !stats_val.is_object() {
        return Err("case stats must be an object".to_owned());
    }
    let wire: WireStats =
        serde_json::from_value(stats_val.clone()).map_err(|e| format!("invalid stats: {e}"))?;
    let plan = match TermStats::new(wire.song_count, wire.terms) {
        Ok(stats) => tamil_search::plan_query(query, V1, &stats),
        Err(e) => Err(e),
    };
    let boundary = match plan {
        Ok(plan) => Ok(boundary_plan(&plan)?),
        Err(e) => Err(e),
    };
    envelope(boundary)
}

fn boundary_plan(plan: &QueryPlan) -> Result<Value, String> {
    let mut v = to_value(plan)?;
    let tokens = v
        .get_mut("tokens")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| "serialized QueryPlan has no tokens array".to_owned())?;
    for (tok_val, tok) in tokens.iter_mut().zip(&plan.tokens) {
        let obj = tok_val
            .as_object_mut()
            .ok_or_else(|| "serialized Token is not an object".to_owned())?;
        obj.insert(
            "span".to_owned(),
            utf16_span(&plan.original, tok.start, tok.end),
        );
    }
    Ok(v)
}

/// C10 native ranking with C18 output spans for both accepted and suggested lines.
fn ranking_case(c: &Value) -> Result<Value, String> {
    let plan: QueryPlan = serde_json::from_value(c["plan"].clone()).map_err(|e| e.to_string())?;
    let candidates: Vec<Candidate> =
        serde_json::from_value(c["candidates"].clone()).map_err(|e| e.to_string())?;
    let (ranking, originals) = tamil_search::rank_with_sources(&plan, &candidates);
    let mut out = to_value(&ranking)?;
    for (key, lines) in [
        ("results", ranking.results),
        ("suggestions", ranking.suggestions),
    ] {
        for (i, line) in lines.iter().enumerate() {
            let source = originals
                .get(&line.line_id)
                .ok_or_else(|| format!("no candidate for line {}", line.line_id))?;
            out[key][i]["spans"] = Value::Array(
                line.spans
                    .iter()
                    .map(|s| utf16_span(source, s.start, s.end))
                    .collect(),
            );
        }
    }
    envelope(Ok(out))
}

// ---- canonical JSON ----

/// Largest integer JavaScript represents exactly (2^53 − 1).
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

/// Appends canonical JSON (contracts, General conventions): keys sorted by
/// code point, no insignificant whitespace, integers only. Integers outside
/// ±(2^53 − 1) are rejected because the WASM side cannot represent them.
fn canonical(v: &Value, out: &mut String) -> Result<(), String> {
    match v {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => {
            let safe = n.as_u64().is_some_and(|x| x <= MAX_SAFE_INTEGER)
                || n.as_i64()
                    .is_some_and(|x| x.unsigned_abs() <= MAX_SAFE_INTEGER);
            if !safe {
                return Err(format!("canonical JSON allows only safe integers, got {n}"));
            }
            out.push_str(&n.to_string());
        }
        Value::String(s) => out.push_str(&serde_json::to_string(s).map_err(|e| e.to_string())?),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical(item, out)?;
            }
            out.push(']');
        }
        Value::Object(m) => {
            // UTF-8 byte order is code point order.
            let mut keys: Vec<&String> = m.keys().collect();
            keys.sort();
            out.push('{');
            for (i, k) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&serde_json::to_string(k).map_err(|e| e.to_string())?);
                out.push(':');
                canonical(&m[k], out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn out_dir_must_not_overlap_fixtures() {
        let f = Path::new("fixtures");
        assert!(check_out_dir(f, Path::new("fixtures")).is_err());
        assert!(check_out_dir(f, Path::new("fixtures/target/x")).is_err());
        assert!(check_out_dir(Path::new("target/fx"), Path::new("target")).is_err());
        assert!(check_out_dir(f, Path::new("out/parity")).is_err());
        assert!(check_out_dir(f, Path::new("target/parity/native")).is_ok());
        assert!(check_out_dir(f, Path::new("target/../fixtures")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn out_dir_symlinked_into_fixtures_is_refused() {
        let root = std::env::temp_dir().join(format!("parity-gen-guard-{}", std::process::id()));
        let fixtures = root.join("fixtures");
        let target = root.join("target");
        fs::create_dir_all(&fixtures).unwrap();
        fs::create_dir_all(&target).unwrap();
        // target/link -> fixtures: an out dir under it is really inside fixtures.
        std::os::unix::fs::symlink(&fixtures, target.join("link")).unwrap();
        let verdict = check_out_dir(&fixtures, &target.join("link").join("out"));
        fs::remove_dir_all(&root).unwrap();
        assert!(verdict.is_err());
    }

    #[test]
    fn empty_fixture_file_is_an_error() {
        assert!(render_file("", normalize_case).is_err());
        assert!(render_file("\n\n", normalize_case).is_err());
    }

    fn canon(v: &Value) -> Result<String, String> {
        let mut s = String::new();
        canonical(v, &mut s).map(|()| s)
    }

    #[test]
    fn canonical_sorts_keys_by_code_point_without_whitespace() {
        let v: Value = serde_json::from_str(r#"{"unit":"utf16","end":2,"start":0}"#).unwrap();
        assert_eq!(canon(&v).unwrap(), r#"{"end":2,"start":0,"unit":"utf16"}"#);
        // U+FF61 sorts before U+1F600 by code point (the WASM side checks the same).
        let v: Value = serde_json::from_str("{\"\u{1F600}\":1,\"\u{FF61}\":2}").unwrap();
        assert_eq!(canon(&v).unwrap(), "{\"\u{FF61}\":2,\"\u{1F600}\":1}");
        let v: Value = serde_json::from_str(r#"[true,null,"a\tb"]"#).unwrap();
        assert_eq!(canon(&v).unwrap(), r#"[true,null,"a\tb"]"#);
    }

    #[test]
    fn canonical_rejects_floats_and_unsafe_integers() {
        assert!(canon(&serde_json::from_str("0.5").unwrap()).is_err());
        assert!(canon(&Value::from(MAX_SAFE_INTEGER + 1)).is_err());
        assert!(canon(&Value::from(-(1_i64 << 53))).is_err());
        assert_eq!(canon(&Value::from(-5)).unwrap(), "-5");
    }

    // C4 golden: `முத்தைத்தரு` is UTF-16 [0, 11); the next token ends at 19.
    #[test]
    fn tokens_case_emits_utf16_spans() {
        let c: Value = serde_json::from_str(r#"{"input":"முத்தைத்தரு பத்தித் திருநகை"}"#).unwrap();
        let line = canon(&tokens_case(&c).unwrap()).unwrap();
        assert!(line.starts_with(
            r#"{"ok":true,"value":[{"script":"tamil","span":{"end":11,"start":0,"unit":"utf16"},"text":"முத்தைத்தரு"},{"script":"tamil","span":{"end":19,"start":12,"unit":"utf16"}"#
        ));
    }

    #[test]
    fn ranking_spans_use_the_winning_candidate_even_when_ids_repeat() {
        let mut case: Value = include_str!("../../../fixtures/ranking/v1.jsonl")
            .lines()
            .map(|row| serde_json::from_str::<Value>(row).unwrap())
            .find(|c| c["id"] == "rank-007")
            .unwrap();
        let mut other = case["candidates"][0].clone();
        other["original_text"] = Value::from("x");
        other["keys"]["roman_skeleton"] = Value::from("x");
        case["candidates"].as_array_mut().unwrap().insert(0, other);
        let ranked = ranking_case(&case).unwrap();
        let span = &ranked["value"]["results"][0]["spans"][0];
        assert_eq!(
            span,
            &serde_json::json!({"start": 0, "end": 19, "unit": "utf16"})
        );
    }

    #[test]
    fn keys_and_queries_cases_emit_boundary_json_and_errors() {
        let kc: Value = serde_json::from_str(r#"{"line":"தமிழ்"}"#).unwrap();
        assert_eq!(
            canon(&keys_case(&kc).unwrap()).unwrap(),
            r#"{"ok":true,"value":{"compact_ascii":"tamiz","normalized":"தமிழ்","roman_key":"thamizh","roman_skeleton":"tamil"}}"#
        );

        let qc: Value =
            serde_json::from_str(r#"{"query":"முத்தை தரு","stats":{"song_count":0,"terms":[]}}"#)
                .unwrap();
        let qv = queries_case(&qc).unwrap();
        assert_eq!(qv["ok"], true);
        assert_eq!(qv["value"]["tokens"][0]["span"]["unit"], "utf16");
        assert_eq!(qv["value"]["tokens"][0]["span"]["end"], 6);

        let empty_qc: Value =
            serde_json::from_str(r#"{"query":"   ","stats":{"song_count":0,"terms":[]}}"#).unwrap();
        assert_eq!(
            canon(&queries_case(&empty_qc).unwrap()).unwrap(),
            r#"{"error":{"code":"EmptyQuery"},"ok":false}"#
        );
    }

    // C12 / C18 error envelope shape.
    #[test]
    fn error_envelope_matches_c12() {
        let v = envelope::<String>(Err(AnalysisError::UnknownRulesVersion { version: 2 })).unwrap();
        assert_eq!(
            canon(&v).unwrap(),
            r#"{"error":{"code":"UnknownRulesVersion","version":2},"ok":false}"#
        );
    }
}
