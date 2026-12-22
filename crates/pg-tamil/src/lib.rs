//! pg_tamil: the analysis and search core as SQL functions (T6.1).
//!
//! Every function wraps `tamil-core` or `tamil-search` and adds no rules of
//! its own. All are `STRICT PARALLEL SAFE`. Those that take a rules version
//! are `IMMUTABLE`, because version 1 never changes; the others are `STABLE`.
//!
//! `tamil_plan_query` and `tamil_rank` use the native JSON of C8 and C10, with
//! byte spans. Every other span is in 1-based characters with an exclusive
//! end, so `substr(text, start, end - start)` returns it (C4).

mod error;
mod explain;
mod scalars;
mod trgm;

use pgrx::JsonB;
use pgrx::iter::TableIterator;
use pgrx::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tamil_core::{AnalysisError, RulesVersion};
use tamil_search::{Candidate, QueryPlan, TermStats, Variant};

use error::{SqlError, invalid, or_raise};
use scalars::Positions;

pg_module_magic!(name, version);

fn to_json<T: Serialize>(value: &T) -> Result<JsonB, SqlError> {
    serde_json::to_value(value)
        .map(JsonB)
        .map_err(|e| invalid(e.to_string()))
}

/// A `snake_case` enum value as its JSON string.
fn wire_name<T: Serialize>(value: &T) -> String {
    match serde_json::to_value(value) {
        Ok(Value::String(s)) => s,
        _ => String::new(),
    }
}

/// The Tamil letters of `input` (C3). Pass text through `tamil_normalize`
/// first if it may hold decomposed or misordered vowel signs.
#[pg_extern(stable, strict, parallel_safe)]
fn tamil_letters(input: &str) -> Vec<String> {
    tamil_core::tamil_letters(input)
        .into_iter()
        .map(str::to_owned)
        .collect()
}

/// The number of C3 units: each Tamil letter counts once, and so does every
/// other character, including spaces and stray marks. Without Tamil this
/// equals `length()`.
#[pg_extern(stable, strict, parallel_safe)]
fn tamil_length(input: &str) -> i32 {
    // Text is under 1 GiB, so the count fits.
    i32::try_from(tamil_core::letters(input).0.len()).unwrap_or(i32::MAX)
}

/// Search normalization (C2).
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_normalize(input: &str, version: i32) -> String {
    let v = or_raise(error::version(version));
    tamil_core::normalize(input, v).text
}

/// Tokens (C4), with spans into `input`.
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_tokenize(
    input: &str,
    version: i32,
) -> TableIterator<
    'static,
    (
        name!(token, String),
        name!(script, String),
        name!(start_char, i32),
        name!(end_char, i32),
    ),
> {
    let v = or_raise(error::version(version));
    let tokens = tamil_core::tokenize(input, v);
    let chars = Positions::new(input, tokens.iter().flat_map(|t| [t.start, t.end]));
    let rows: Vec<_> = tokens
        .into_iter()
        .map(|t| {
            (
                t.text,
                wire_name(&t.script),
                chars.at(t.start),
                chars.at(t.end),
            )
        })
        .collect();
    TableIterator::new(rows)
}

/// The search keys of one document line (C9).
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_search_keys(line: &str, profile: &str, version: i32) -> JsonB {
    or_raise((|| {
        let v = error::version(version)?;
        error::profile(profile)?;
        to_json(&tamil_search::line_keys(line, v)?)
    })())
}

/// The query as this variant reads it.
fn variant_text(v: &Variant) -> String {
    let words: Vec<&str> = v.tokens.iter().map(|t| t.text.as_str()).collect();
    words.join(" ")
}

/// The bounded whole-query variants (C8) as readable text, cheapest first.
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_candidates(
    query: &str,
    profile: &str,
    version: i32,
) -> TableIterator<
    'static,
    (
        name!(variant, String),
        name!(kind, String),
        name!(cost, i32),
    ),
> {
    let plan = or_raise((|| {
        let v = error::version(version)?;
        error::profile(profile)?;
        Ok(tamil_search::plan_query(query, v, &TermStats::empty())?)
    })());
    // Skeletons merge variants that differ only in a doubled consonant. The
    // compact patterns keep those apart, but in a mixed query they hold only
    // the Tamil words.
    let compact = plan.compact_patterns.iter().filter(|_| plan.tamil_only);
    let mut rows: Vec<(String, String, i32)> = Vec::new();
    for v in compact.chain(&plan.skeleton_variants) {
        let text = variant_text(v);
        if !rows.iter().any(|(seen, _, _)| *seen == text) {
            rows.push((text, wire_name(&v.kind), i32::from(v.cost)));
        }
    }
    rows.sort_by_key(|&(_, _, cost)| cost);
    TableIterator::new(rows)
}

/// Why `line` matches `query`: tier, score, spans, evidence and penalties.
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_explain_match(line: &str, query: &str, profile: &str, version: i32) -> JsonB {
    or_raise((|| {
        let v = error::version(version)?;
        error::profile(profile)?;
        to_json(&explain::explain(line, query, v)?)
    })())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireStats {
    song_count: u32,
    terms: Vec<(String, u32)>,
}

/// Serde also reads a struct from an array of its fields. The wire format
/// does not (General conventions).
fn object(value: Value, name: &str) -> Result<Value, SqlError> {
    if value.is_object() {
        Ok(value)
    } else {
        Err(invalid(format!("{name} must be an object")))
    }
}

fn parse_stats(stats: Value) -> Result<WireStats, SqlError> {
    serde_json::from_value(object(stats, "stats")?)
        .map_err(|e| invalid(format!("invalid stats: {e}")))
}

/// The query plan (C8) as native JSON.
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_plan_query(query: &str, version: i32, stats: JsonB) -> JsonB {
    or_raise((|| {
        let wire = parse_stats(stats.0)?;
        let v = error::version(version)?;
        let stats = TermStats::new(wire.song_count, wire.terms)?;
        to_json(&tamil_search::plan_query(query, v, &stats)?)
    })())
}

/// C1 limits, and what they allow a plan or a line's keys to hold. A plan
/// from `tamil_plan_query` is always inside them. Without them a hand-made
/// plan could make ranking arbitrarily slow.
const MAX_QUERY_SCALARS: usize = 200;
const MAX_LINE_BYTES: usize = 4096;
const MAX_VARIANTS: usize = 8;
/// Text in one variant, or in any other field of a plan, all strings added up.
const MAX_PLAN_TEXT: usize = 8192;
/// No C5 to C7 key is more than four times as long as its line.
const MAX_KEY_BYTES: usize = 4 * MAX_LINE_BYTES;

/// The bytes of every string in `v`, or `None` if an array has more items
/// than a query has characters.
fn text_bytes(v: &Value) -> Option<usize> {
    match v {
        Value::String(s) => Some(s.len()),
        Value::Array(items) if items.len() > MAX_QUERY_SCALARS => None,
        Value::Array(items) => items.iter().map(text_bytes).sum(),
        Value::Object(fields) => fields.values().map(text_bytes).sum(),
        _ => Some(0),
    }
}

/// `original` is not checked here, because the planner keeps it untrimmed.
fn plan_field_is_bounded(name: &str, v: &Value) -> bool {
    let fits = |part| text_bytes(part).is_some_and(|n| n <= MAX_PLAN_TEXT);
    match (name, v) {
        ("original", _) => true,
        ("compact_patterns" | "skeleton_variants", Value::Array(variants)) => {
            variants.len() <= MAX_VARIANTS && variants.iter().all(fits)
        }
        _ => fits(v),
    }
}

fn parse_plan(plan: Value) -> Result<QueryPlan, SqlError> {
    let plan = object(plan, "plan")?;
    let bounded = plan
        .as_object()
        .into_iter()
        .flatten()
        .all(|(name, v)| plan_field_is_bounded(name, v));
    let plan: QueryPlan =
        serde_json::from_value(plan).map_err(|e| invalid(format!("invalid plan: {e}")))?;
    RulesVersion::try_from(plan.rules_version)?;
    let scalars = plan.original.trim().chars().count();
    if scalars > MAX_QUERY_SCALARS {
        return Err(AnalysisError::QueryTooLong { scalars }.into());
    }
    if !bounded {
        return Err(invalid("plan is larger than any query can produce"));
    }
    // C12: token spans must index `original`.
    if plan
        .tokens
        .iter()
        .any(|t| plan.original.get(t.start..t.end).is_none())
    {
        return Err(invalid(
            "a token span does not lie on character boundaries of plan.original",
        ));
    }
    Ok(plan)
}

fn parse_candidate(candidate: Value) -> Result<Candidate, SqlError> {
    let c: Candidate = serde_json::from_value(object(candidate, "candidate")?)
        .map_err(|e| invalid(format!("invalid candidate: {e}")))?;
    let bytes = c.original_text.len();
    if bytes > MAX_LINE_BYTES {
        return Err(AnalysisError::InputTooLarge { bytes }.into());
    }
    let keys = [
        &c.keys.normalized,
        &c.keys.compact_ascii,
        &c.keys.roman_key,
        &c.keys.roman_skeleton,
    ];
    if keys.iter().any(|k| k.len() > MAX_KEY_BYTES) {
        return Err(invalid(
            "candidate keys are larger than any line can produce",
        ));
    }
    Ok(c)
}

/// Ranks candidate lines (C10). Plan, candidates and result are native JSON.
#[pg_extern(immutable, strict, parallel_safe)]
fn tamil_rank(plan: JsonB, candidates: JsonB) -> JsonB {
    or_raise((|| {
        let plan = parse_plan(plan.0)?;
        let Value::Array(items) = candidates.0 else {
            return Err(invalid("candidates must be an array"));
        };
        let candidates = items
            .into_iter()
            .map(parse_candidate)
            .collect::<Result<Vec<_>, _>>()?;
        // Lets statement_timeout and cancellation stop a long ranking.
        let ranking = tamil_search::rank_polled(&plan, &candidates, &mut || {
            pgrx::check_for_interrupts!();
        });
        to_json(&ranking)
    })())
}

#[cfg(any(test, feature = "pg_test"))]
#[pg_schema]
mod tests {
    use pgrx::JsonB;
    use pgrx::prelude::*;
    use serde_json::{Value, json};

    const OPENING: &str = "முத்தைத்தரு பத்தித் திருநகை";

    fn text(sql: &str) -> String {
        Spi::get_one::<String>(sql).unwrap().unwrap()
    }

    fn json_of(sql: &str) -> Value {
        serde_json::from_str(&text(&format!("SELECT ({sql})::text"))).unwrap()
    }

    /// Runs `sql`, which must raise. Returns its SQLSTATE, message and DETAIL.
    fn error_of(sql: &str) -> (String, String, String) {
        Spi::run(
            "CREATE OR REPLACE FUNCTION pg_temp.error_of(q text) RETURNS text[]
             LANGUAGE plpgsql AS $$
             DECLARE s text; m text; d text;
             BEGIN
               EXECUTE q;
               RETURN ARRAY['none', '', ''];
             EXCEPTION WHEN OTHERS THEN
               GET STACKED DIAGNOSTICS s = RETURNED_SQLSTATE, m = MESSAGE_TEXT,
                                       d = PG_EXCEPTION_DETAIL;
               RETURN ARRAY[s, m, d];
             END $$",
        )
        .unwrap();
        let mut parts =
            Spi::get_one_with_args::<Vec<String>>("SELECT pg_temp.error_of($1)", &[sql.into()])
                .unwrap()
                .unwrap()
                .into_iter();
        let mut next = || parts.next().unwrap();
        (next(), next(), next())
    }

    /// The C18 `QueryPlan` example.
    fn c18_plan() -> Value {
        json!({"rules_version": 1, "original": "muthai tharu pathi", "normalized": "muthai tharu pathi",
         "scripts": ["latin"],
         "tokens": [{"text": "muthai", "script": "latin", "span": {"start": 0, "end": 6, "unit": "byte"}},
                    {"text": "tharu", "script": "latin", "span": {"start": 7, "end": 12, "unit": "byte"}},
                    {"text": "pathi", "script": "latin", "span": {"start": 13, "end": 18, "unit": "byte"}}],
         "tamil_only": false, "literal": null, "compact_patterns": [],
         "skeleton_variants": [
           {"text": "mutaitarupati", "cost": 0, "kind": "literal", "tokens": [
             {"text": "muthai", "compact": null, "skeleton": "mutai", "source_tokens": {"start": 0, "end": 1}},
             {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
             {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]},
           {"text": "mutetarupati", "cost": 300, "kind": "spelling", "tokens": [
             {"text": "muthe", "compact": null, "skeleton": "mute", "source_tokens": {"start": 0, "end": 1}},
             {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
             {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]}],
         "fragments": [
           {"token_index": 0, "compact": null, "skeleton": "mutai", "idf_bp": 10000, "ubiquitous": false},
           {"token_index": 1, "compact": null, "skeleton": "taru", "idf_bp": 10000, "ubiquitous": false},
           {"token_index": 2, "compact": null, "skeleton": "pati", "idf_bp": 10000, "ubiquitous": false}],
         "stats_song_count": 0, "fuzzy_enabled": true, "accept_threshold": 5000})
    }

    /// The C18 `Candidate` example.
    fn c18_candidate() -> Value {
        json!({"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
         "original_text": OPENING,
         "keys": {"normalized": OPENING, "compact_ascii": "muttYttarupattittirunakY",
                  "roman_key": "muththaiththaru paththith thirunagai",
                  "roman_skeleton": "mutaitarupatitirunakai"},
         "branch": "c", "skeleton_distance_bp": 714, "variant_index": 0, "alias": null})
    }

    fn rank_sql(plan: &Value, candidates: &Value) -> String {
        format!("tamil_rank($j${plan}$j$, $j${candidates}$j$)")
    }

    #[pg_test]
    fn tamil_letters_golden() {
        assert_eq!(
            Spi::get_one::<bool>("SELECT tamil_letters('தமிழ்') = '{த,மி,ழ்}'"),
            Ok(Some(true))
        );
        assert_eq!(text("SELECT tamil_letters('no Tamil')::text"), "{}");
    }

    // One per Tamil letter, one per other scalar: equal to length() without Tamil.
    #[pg_test]
    fn tamil_length_counts_letters_and_other_scalars() {
        for (input, want) in [
            ("தமிழ்", 3),
            ("ஸ்ரீமுருகா", 4),
            ("முருகன் temple", 11),
            ("a b1", 4),
            ("", 0),
        ] {
            assert_eq!(
                Spi::get_one_with_args::<i32>("SELECT tamil_length($1)", &[input.into()]),
                Ok(Some(want)),
                "{input}"
            );
        }
    }

    #[pg_test]
    fn tamil_normalize_folds_and_collapses_spaces() {
        assert_eq!(
            text(r"SELECT tamil_normalize(E'ஶிவ\u200D  சிவ ', 1)"),
            "ஸிவ சிவ"
        );
    }

    // C4 spans in SQL are 1-based scalars, end exclusive: substr() returns the token.
    #[pg_test]
    fn tamil_tokenize_spans_work_with_substr() {
        assert_eq!(
            text(
                "SELECT string_agg(token || '/' || script || '/' || start_char || '-' || end_char, ' '
                                   ORDER BY ord)
                 FROM tamil_tokenize('முருகன் Temple 12', 1) WITH ORDINALITY
                      AS t(token, script, start_char, end_char, ord)"
            ),
            "முருகன்/tamil/1-8 Temple/latin/9-15 12/digit/16-18"
        );
        assert_eq!(
            text(
                "SELECT string_agg(substr(s, start_char, end_char - start_char), '|' ORDER BY start_char)
                 FROM (VALUES ('முருகன் Temple 12')) v(s), tamil_tokenize(s, 1)"
            ),
            "முருகன்|Temple|12"
        );
    }

    #[pg_test]
    fn tamil_search_keys_golden() {
        assert_eq!(
            json_of(&format!("tamil_search_keys('{OPENING}', 'literature', 1)")),
            c18_candidate()["keys"]
        );
    }

    // C8 goldens, shown as text a reader can recognise.
    #[pg_test]
    fn tamil_candidates_lists_bounded_variants() {
        let rows = |q: &str| {
            text(&format!(
                "SELECT string_agg(variant || '/' || kind || '/' || cost, ', ' ORDER BY ord)
                 FROM tamil_candidates('{q}', 'literature', 1) WITH ORDINALITY
                      AS t(variant, kind, cost, ord)"
            ))
        };
        assert_eq!(
            rows("முத்தை தரு"),
            "முத்தை தரு/literal/0, முத்தைத் தரு/gemination/300"
        );
        assert_eq!(
            rows("அத்திக்கு இறை"),
            "அத்திக்கு இறை/literal/0, அத்திக்கிறை/elision/400"
        );
        assert_eq!(
            rows("aththikku irai"),
            "aththikku irai/literal/0, aththikku ire/spelling/300, aththikk irai/elision/400"
        );
        assert_eq!(
            rows("muthai தரு"),
            "muthai தரு/literal/0, muthe தரு/spelling/300"
        );
    }

    #[pg_test]
    fn tamil_plan_query_equals_the_c18_plan_example() {
        assert_eq!(
            json_of(
                r#"tamil_plan_query('muthai tharu pathi', 1, '{"song_count": 0, "terms": []}')"#
            ),
            c18_plan()
        );
    }

    #[pg_test]
    fn tamil_rank_golden_6873() {
        assert_eq!(
            json_of(&rank_sql(&c18_plan(), &json!([c18_candidate()]))),
            json!({"status": "ok",
             "results": [{"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
                          "tier": "approximate", "match_kind": "transliteration", "score": 6873,
                          "spans": [{"start": 0, "end": 55, "unit": "byte"}],
                          "evidence": ["ordered_terms", "roman_skeleton", "token_coverage"]}],
             "songs": [{"song_id": 6, "song_number": "6", "score": 6873, "match_kind": "transliteration",
                        "supporting_line_ids": [6001], "supporting_line_nos": [1]}],
             "suggestions": []})
        );
    }

    // Exact Tamil: one 1-based scalar span that substr() can cut out.
    #[pg_test]
    fn tamil_explain_match_verified_tier() {
        assert_eq!(
            json_of(&format!(
                "tamil_explain_match('{OPENING}', 'பத்தித் திருநகை', 'literature', 1)"
            )),
            json!({"matched": true, "accepted": true, "tier": "exact_original", "match_kind": "literal",
                   "score": 9999, "accept_threshold": 5000,
                   "spans": [{"start": 13, "end": 28, "unit": "char"}],
                   "evidence": ["literal_substring"], "penalties": null})
        );
    }

    // The C10 golden, with the distance pg_trgm gives for these two skeletons.
    #[pg_test]
    fn tamil_explain_match_reports_penalties() {
        Spi::run("CREATE EXTENSION pg_trgm").unwrap();
        let distance = Spi::get_one::<i32>(
            "SELECT round((('mutaitarupati' <<-> 'mutaitarupatitirunakai') * 10000)::numeric)::int",
        )
        .unwrap()
        .unwrap();
        let got = json_of(&format!(
            "tamil_explain_match('{OPENING}', 'muthai tharu pathi', 'literature', 1)"
        ));
        assert_eq!(
            got["penalties"],
            json!({"variant": "muthai tharu pathi", "variant_kind": "literal", "variant_cost": 0,
                   "skeleton_distance_bp": distance})
        );
        let mut c = c18_candidate();
        c["skeleton_distance_bp"] = distance.into();
        let ranked = json_of(&rank_sql(&c18_plan(), &json!([c])));
        assert_eq!(got["score"], ranked["results"][0]["score"]);
        assert_eq!(
            got["spans"],
            json!([{"start": 1, "end": 20, "unit": "char"}])
        );
        assert_eq!(got["accepted"], true);
    }

    #[pg_test]
    fn tamil_explain_match_without_a_match() {
        assert_eq!(
            json_of(&format!(
                "tamil_explain_match('{OPENING}', 'xylophone', 'literature', 1)"
            )),
            json!({"matched": false, "accepted": false, "tier": null, "match_kind": null, "score": null,
                   "accept_threshold": 5000, "spans": [], "evidence": [], "penalties": null})
        );
    }

    // explain must score with the distance search uses, so the Rust copy of
    // word_similarity has to agree with pg_trgm on every pair, on every major.
    #[pg_test]
    fn word_distance_matches_pg_trgm() {
        Spi::run("CREATE EXTENSION pg_trgm").unwrap();
        let words: Vec<String> = include_str!("../../../fixtures/keys/v1.jsonl")
            .lines()
            .map(|l| serde_json::from_str::<Value>(l).unwrap())
            .flat_map(|c| {
                let line = c["line"].as_str().unwrap().to_owned();
                tamil_search::line_keys(&line, tamil_core::RulesVersion::V1)
                    .map(|k| k.roman_skeleton)
            })
            .chain(["a", "ab", "aaaa", "ababab", "mutaitarupati", "mutetarupati"].map(String::from))
            .collect();
        assert!(words.len() > 20);
        let want = Spi::get_one_with_args::<Vec<i32>>(
            "SELECT array_agg(round(((a <<-> b) * 10000)::numeric)::int ORDER BY i, j)
             FROM unnest($1) WITH ORDINALITY x(a, i), unnest($1) WITH ORDINALITY y(b, j)",
            &[words.clone().into()],
        )
        .unwrap()
        .unwrap();
        let mut want = want.into_iter();
        for a in &words {
            for b in &words {
                assert_eq!(
                    Some(i32::from(crate::trgm::word_distance_bp(a, b))),
                    want.next(),
                    "{a} <<-> {b}"
                );
            }
        }
    }

    // C12: SQLSTATE 22023, the code first in the message, the error object in DETAIL.
    #[pg_test]
    fn analysis_errors_raise_22023_with_detail() {
        let empty = r#"'{"song_count": 0, "terms": []}'"#;
        let long = "a".repeat(201);
        for (sql, code, detail) in [
            (
                "SELECT tamil_normalize('a', 2)".into(),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                "SELECT * FROM tamil_tokenize('a', 2)".into(),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                "SELECT tamil_search_keys('a', 'literature', 2)".into(),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                "SELECT * FROM tamil_candidates('a', 'literature', 2)".into(),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                "SELECT tamil_explain_match('a', 'a', 'literature', 2)".into(),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                format!("SELECT tamil_plan_query('a', 2, {empty})"),
                "UnknownRulesVersion",
                r#"{"code":"UnknownRulesVersion","version":2}"#,
            ),
            (
                format!("SELECT tamil_plan_query('{long}', 1, {empty})"),
                "QueryTooLong",
                r#"{"code":"QueryTooLong","scalars":201}"#,
            ),
            (
                format!("SELECT tamil_plan_query(' ', 1, {empty})"),
                "EmptyQuery",
                r#"{"code":"EmptyQuery"}"#,
            ),
            (
                r#"SELECT tamil_plan_query('a', 1, '{"song_count": 1, "terms": [["a", 2]]}')"#
                    .into(),
                "StatsInvalid",
                r#"{"code":"StatsInvalid"}"#,
            ),
            (
                "SELECT tamil_search_keys(repeat('a', 4097), 'literature', 1)".into(),
                "InputTooLarge",
                r#"{"bytes":4097,"code":"InputTooLarge"}"#,
            ),
        ] {
            let (state, message, got) = error_of(&sql);
            assert_eq!((state.as_str(), got.as_str()), ("22023", detail), "{sql}");
            assert!(message.starts_with(&format!("{code}: ")), "{message}");
        }
    }

    // What C12 calls InvalidInput in the WASM adapter: values SQL typing lets through.
    #[pg_test]
    fn invalid_input_raises_22023() {
        let plan = c18_plan();
        let mut split = plan.clone();
        split["original"] = "தமிழ்".into();
        let mut future = plan.clone();
        future["rules_version"] = 2.into();
        for sql in [
            "SELECT tamil_normalize('a', -1)".to_owned(),
            "SELECT tamil_search_keys('a', 'news', 1)".to_owned(),
            "SELECT * FROM tamil_candidates('a', 'news', 1)".to_owned(),
            "SELECT tamil_explain_match('a', 'a', 'news', 1)".to_owned(),
            "SELECT tamil_plan_query('a', 1, '{}')".to_owned(),
            "SELECT tamil_plan_query('a', 1, '[0, []]')".to_owned(),
            "SELECT tamil_rank('{}', '[]')".to_owned(),
            format!("SELECT {}", rank_sql(&plan, &json!([{}]))),
            // Token spans must lie on character boundaries of `original`.
            format!("SELECT {}", rank_sql(&split, &json!([]))),
        ] {
            let (state, message, detail) = error_of(&sql);
            assert_eq!(state, "22023", "{sql}: {message}");
            assert!(message.starts_with("InvalidInput: "), "{message}");
            let detail: Value = serde_json::from_str(&detail).unwrap();
            assert_eq!(detail["code"], "InvalidInput");
        }
        let (_, _, detail) = error_of(&format!("SELECT {}", rank_sql(&future, &json!([]))));
        assert_eq!(detail, r#"{"code":"UnknownRulesVersion","version":2}"#);
    }

    // A forged plan or oversized candidates must not buy unbounded work. These
    // are the sizes that the planner and C1 allow.
    #[pg_test]
    fn tamil_rank_rejects_inputs_larger_than_search_can_produce() {
        let with = |path: &str, value: Value| {
            let mut plan = c18_plan();
            *plan.pointer_mut(path).unwrap() = value;
            plan
        };
        let variants = |n: usize| Value::Array(vec![c18_plan()["skeleton_variants"][0].clone(); n]);
        assert_eq!(
            Spi::get_one::<bool>(&format!(
                "SELECT {} IS NOT NULL",
                rank_sql(&with("/skeleton_variants", variants(8)), &json!([]))
            )),
            Ok(Some(true))
        );
        for plan in [
            with("/skeleton_variants", variants(9)),
            with("/compact_patterns", variants(9)),
            with(
                "/fragments",
                Value::Array(vec![c18_plan()["fragments"][0].clone(); 201]),
            ),
            with("/fragments/0/skeleton", "a".repeat(8192).into()),
            with("/skeleton_variants/0/tokens", {
                let mut token = c18_plan()["skeleton_variants"][0]["tokens"][0].clone();
                token["skeleton"] = "a".repeat(100).into();
                Value::Array(vec![token; 100])
            }),
        ] {
            let (state, message, _) = error_of(&format!("SELECT {}", rank_sql(&plan, &json!([]))));
            assert_eq!(state, "22023");
            assert!(message.starts_with("InvalidInput: "), "{message}");
        }
        // The largest plans that real queries give are accepted.
        for query in ["க்ஷ", "ஸ்ரீ ", "க1", "கொ", "oa", "aiu ", "ஔ ", "ǰa1"]
        {
            let query: String = query.chars().cycle().take(200).collect();
            assert_eq!(
                Spi::get_one_with_args::<bool>(
                    "SELECT tamil_rank(tamil_plan_query($1, 1, '{\"song_count\":0,\"terms\":[]}'), '[]') IS NOT NULL",
                    &[query.as_str().into()],
                ),
                Ok(Some(true)),
                "{query}"
            );
        }
        let long = with("/original", format!("{:201}|", "muthai tharu pathi").into());
        let (_, _, detail) = error_of(&format!("SELECT {}", rank_sql(&long, &json!([]))));
        assert_eq!(detail, r#"{"code":"QueryTooLong","scalars":202}"#);

        let mut c = c18_candidate();
        c["original_text"] = "a".repeat(4097).into();
        let (_, _, detail) = error_of(&format!("SELECT {}", rank_sql(&c18_plan(), &json!([c]))));
        assert_eq!(detail, r#"{"bytes":4097,"code":"InputTooLarge"}"#);
        let mut c = c18_candidate();
        c["keys"]["roman_skeleton"] = "a".repeat(16_385).into();
        let (state, message, _) =
            error_of(&format!("SELECT {}", rank_sql(&c18_plan(), &json!([c]))));
        assert_eq!(state, "22023");
        assert!(message.starts_with("InvalidInput: "), "{message}");
    }

    // A pending cancel or statement_timeout must stop a ranking between
    // candidates. PostgreSQL would also notice it after the function returns,
    // so the error has to be caught around the call itself.
    #[pg_test]
    fn tamil_rank_can_be_cancelled() {
        unsafe {
            pg_sys::QueryCancelPending = 1;
            pg_sys::InterruptPending = 1;
        }
        let stopped = PgTryBuilder::new(|| {
            crate::tamil_rank(JsonB(c18_plan()), JsonB(json!([c18_candidate()])));
            false
        })
        .catch_when(PgSqlErrorCode::ERRCODE_QUERY_CANCELED, |_| true)
        .execute();
        unsafe {
            pg_sys::QueryCancelPending = 0;
            pg_sys::InterruptPending = 0;
        }
        assert!(stopped);
    }

    // Overlapping spans (CR-9) walk backwards. Order must not matter.
    #[pg_test]
    fn char_positions_accept_offsets_in_any_order() {
        let text = "aதமிb";
        let at = crate::scalars::Positions::new(text, [11, 0, 4, 1, 4, 10]);
        assert_eq!([0, 1, 4, 10, 11].map(|b| at.at(b)), [1, 2, 3, 5, 6]);
    }

    #[pg_test]
    fn functions_are_strict() {
        assert_eq!(
            Spi::get_one::<bool>(
                "SELECT tamil_normalize(NULL, 1) IS NULL AND tamil_rank(NULL, '[]') IS NULL"
            ),
            Ok(Some(true))
        );
    }

    // The T6.1 table, read back from the catalog. Any function not listed here fails.
    #[pg_test]
    fn volatility_parallel_safety_and_types_match_the_table() {
        let got = text(
            "SELECT string_agg(concat_ws(' ', p.proname, pg_get_function_identity_arguments(p.oid), '->',
                      pg_get_function_result(p.oid), p.provolatile, p.proisstrict, p.proparallel), E'\n'
                      ORDER BY p.proname)
             FROM pg_proc p
             JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
             JOIN pg_extension e ON d.refclassid = 'pg_extension'::regclass AND e.oid = d.refobjid
             WHERE e.extname = 'pg_tamil' AND p.pronamespace <> 'tests'::regnamespace",
        );
        let want = "\
tamil_candidates query text, profile text, version integer -> TABLE(variant text, kind text, cost integer) i t s
tamil_explain_match line text, query text, profile text, version integer -> jsonb i t s
tamil_length input text -> integer s t s
tamil_letters input text -> text[] s t s
tamil_normalize input text, version integer -> text i t s
tamil_plan_query query text, version integer, stats jsonb -> jsonb i t s
tamil_rank plan jsonb, candidates jsonb -> jsonb i t s
tamil_search_keys line text, profile text, version integer -> jsonb i t s
tamil_tokenize input text, version integer -> TABLE(token text, script text, start_char integer, end_char integer) i t s";
        assert_eq!(got, want);
    }

    // Version 1 never changes, so its functions must be usable in an index.
    #[pg_test]
    fn immutable_functions_work_in_generated_columns() {
        Spi::run(
            "CREATE TABLE t (line text, skeleton text GENERATED ALWAYS AS
               (tamil_search_keys(line, 'literature', 1) ->> 'roman_skeleton') STORED)",
        )
        .unwrap();
        Spi::run_with_args("INSERT INTO t VALUES ($1)", &[OPENING.into()]).unwrap();
        assert_eq!(text("SELECT skeleton FROM t"), "mutaitarupatitirunakai");
    }
}

/// Required by `cargo pgrx test`.
#[cfg(test)]
pub mod pg_test {
    pub fn setup(_options: Vec<&str>) {}

    #[must_use]
    pub fn postgresql_conf_options() -> Vec<&'static str> {
        vec![]
    }
}
