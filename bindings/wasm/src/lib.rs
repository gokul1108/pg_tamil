//! WASM bindings: analysis and search exports (C1–C10, C12, C13, C18).
//!
//! Every export returns the C12 envelope and never throws: `{ok: true, value}`
//! or `{ok: false, error: {code, …snake_case fields}}`. Arguments arrive as
//! `JsValue` and are read exclusively through primitive checks and `catch`-
//! annotated `Reflect` calls, so wrong JS types, cyclic objects, revoked
//! proxies and throwing getters always become `InvalidInput` instead of
//! throwing or coercing.
//!
//! A JS string with lone surrogates reaches Rust with each lone surrogate
//! replaced by U+FFFD. Both are one UTF-16 unit, so UTF-16 spans computed
//! against the Rust string index the caller's string unchanged.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tamil_core::{AnalysisError, RulesVersion, Script, span};
use tamil_search::{
    Candidate, Evidence, Fragment, MatchKind, QueryPlan, RankStatus, RankedLine, RankedSong,
    TermStats, Tier, Variant, Verified,
};
use wasm_bindgen::{JsCast, prelude::*};

/// Maximum JS array length accepted on input (large enough for 65,536-byte
/// song line arrays and corpus `TermStats`, while rejecting sparse `2^31` arrays).
const MAX_ARRAY_LEN: u32 = 1_000_000;

/// Largest integer magnitude JS represents exactly (`2^53 - 1`, General conventions).
const MAX_SAFE_INTEGER: i64 = (1_i64 << 53) - 1;

/// The rules version this build implements.
#[wasm_bindgen(js_name = rulesVersion)]
pub fn rules_version() -> u32 {
    u32::from(RulesVersion::V1)
}

/// SHA-256 of the rules bundle (C13).
#[wasm_bindgen(js_name = bundleSha256)]
pub fn bundle_sha256() -> String {
    tamil_search::BUNDLE_SHA256.to_owned()
}

/// C2 search normalization: the normalized text.
#[wasm_bindgen]
pub fn normalize(text: JsValue, version: JsValue) -> JsValue {
    envelope(text_arg(&text, "text").and_then(|text| {
        let v = version_arg(&version)?;
        Ok(tamil_core::normalize(&text, v).text)
    }))
}

/// C3 letters of already-normalized text: the texts of its `Letter` units.
#[wasm_bindgen]
pub fn letters(text: JsValue) -> JsValue {
    envelope(text_arg(&text, "text").map(|text| {
        tamil_core::tamil_letters(&text)
            .into_iter()
            .map(str::to_owned)
            .collect::<Vec<_>>()
    }))
}

/// C4 tokens with boundary (UTF-16) spans into the original text.
#[wasm_bindgen]
pub fn tokenize(text: JsValue, version: JsValue) -> JsValue {
    envelope(text_arg(&text, "text").and_then(|text| {
        let v = version_arg(&version)?;
        Ok(boundary_tokens(&text, v))
    }))
}

/// Immutable per-snapshot state. The JS adapter owns the handle for exactly
/// as long as the associated edition statistics remain reachable.
#[wasm_bindgen]
pub struct PreparedStats(Result<TermStats, WasmError>);

#[wasm_bindgen]
impl PreparedStats {
    #[wasm_bindgen(constructor)]
    pub fn new(stats: JsValue) -> Self {
        Self(
            parse_stats_arg(&stats)
                .and_then(|wire| Ok(TermStats::new(wire.song_count, wire.terms)?)),
        )
    }

    pub fn validation(&self) -> JsValue {
        match &self.0 {
            Ok(_) => envelope(Ok(())),
            Err(e) => error_to_js(e).unwrap_or(JsValue::NULL),
        }
    }

    pub fn plan(&self, query: JsValue, version: JsValue) -> JsValue {
        let stats = match &self.0 {
            Ok(stats) => stats,
            Err(e) => return error_to_js(e).unwrap_or(JsValue::NULL),
        };
        envelope((|| {
            let query = text_arg(&query, "query")?;
            let plan = tamil_search::plan_query(&query, version_arg(&version)?, stats)?;
            Ok(boundary_plan(plan))
        })())
    }
}

/// C8 query plan with boundary (UTF-16) token spans into `original`.
#[wasm_bindgen(js_name = planQuery)]
pub fn plan_query(query: JsValue, version: JsValue, stats: JsValue) -> JsValue {
    envelope((|| {
        let query = text_arg(&query, "query")?;
        let raw_version = u32_arg(&version, "version must be an unsigned 32-bit integer")?;
        let wire_stats = parse_stats_arg(&stats)?;
        let v = RulesVersion::try_from(raw_version)?;
        let term_stats = TermStats::new(wire_stats.song_count, wire_stats.terms)?;
        let plan = tamil_search::plan_query(&query, v, &term_stats)?;
        Ok(boundary_plan(plan))
    })())
}

/// C9 document line keys (`normalized`, `compact_ascii`, `roman_key`, `roman_skeleton`).
#[wasm_bindgen(js_name = lineKeys)]
pub fn line_keys(line: JsValue, version: JsValue) -> JsValue {
    envelope((|| {
        let line = text_arg(&line, "line")?;
        let v = version_arg(&version)?;
        Ok(tamil_search::line_keys(&line, v)?)
    })())
}

/// C9 deduplicated, scalar-sorted normalized Tamil terms of a song's lyric lines.
#[wasm_bindgen(js_name = songTerms)]
pub fn song_terms(lines: JsValue, version: JsValue) -> JsValue {
    envelope((|| {
        let lines = parse_lines_arg(&lines)?;
        let v = version_arg(&version)?;
        let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
        Ok(tamil_search::song_terms(&refs, v)?)
    })())
}

/// C10 verified tiers against one original line, with UTF-16 output spans.
/// Accepts `"byte"` or `"utf16"` token spans in `plan_json` (C12).
#[wasm_bindgen]
pub fn verify(plan_json: JsValue, original_line: JsValue) -> JsValue {
    envelope((|| {
        let plan = parse_plan_arg(&plan_json)?;
        let line = text_arg(&original_line, "originalLine")?;
        Ok(tamil_search::verify(&plan, &line).map(|v| boundary_verified(&line, v)))
    })())
}

/// C10 ranking with C18 highlights into each winning line's original text.
#[wasm_bindgen]
pub fn rank(plan_json: JsValue, candidates: JsValue) -> JsValue {
    envelope((|| {
        let plan = parse_plan_arg(&plan_json)?;
        let candidates = parse_candidates_arg(&candidates)?;
        let (ranked, originals) = tamil_search::rank_with_sources(&plan, &candidates);
        let boundary = |line: RankedLine| {
            let text = originals
                .get(&line.line_id)
                .ok_or_else(|| invalid_input("ranked line has no source"))?;
            let spans = line
                .spans
                .into_iter()
                .map(|span| Utf16Span {
                    start: span::bytes_to_utf16(text, span.start),
                    end: span::bytes_to_utf16(text, span.end),
                    unit: "utf16",
                })
                .collect();
            Ok(BoundaryLine {
                line_id: line.line_id,
                song_id: line.song_id,
                song_number: line.song_number,
                line_no: line.line_no,
                source_revision: line.source_revision,
                tier: line.tier,
                match_kind: line.match_kind,
                score: line.score,
                spans,
                evidence: line.evidence,
            })
        };
        Ok(BoundaryRanking {
            status: ranked.status,
            results: ranked
                .results
                .into_iter()
                .map(boundary)
                .collect::<Result<_, WasmError>>()?,
            songs: ranked.songs,
            suggestions: ranked
                .suggestions
                .into_iter()
                .map(boundary)
                .collect::<Result<_, WasmError>>()?,
        })
    })())
}

#[derive(Serialize)]
struct BoundaryRanking {
    status: RankStatus,
    results: Vec<BoundaryLine>,
    songs: Vec<RankedSong>,
    suggestions: Vec<BoundaryLine>,
}

#[derive(Serialize)]
struct BoundaryLine {
    line_id: i64,
    song_id: i64,
    song_number: String,
    line_no: i32,
    source_revision: i32,
    tier: Tier,
    match_kind: MatchKind,
    score: u16,
    spans: Vec<Utf16Span>,
    evidence: Vec<Evidence>,
}

/// A C4 token in boundary JSON: `{"text", "script", "span": {…, "unit": "utf16"}}`.
#[derive(Debug, PartialEq, Eq, Serialize)]
struct BoundaryToken {
    text: String,
    script: Script,
    span: Utf16Span,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
struct Utf16Span {
    start: usize,
    end: usize,
    unit: &'static str,
}

/// A C8 `QueryPlan` in boundary JSON: token spans are UTF-16 into `original` (C18).
#[derive(Debug, PartialEq, Eq, Serialize)]
struct BoundaryQueryPlan {
    rules_version: u32,
    original: String,
    normalized: String,
    scripts: Vec<Script>,
    tokens: Vec<BoundaryToken>,
    tamil_only: bool,
    literal: Option<String>,
    compact_patterns: Vec<Variant>,
    skeleton_variants: Vec<Variant>,
    fragments: Vec<Fragment>,
    stats_song_count: u32,
    fuzzy_enabled: bool,
    accept_threshold: u16,
}

/// A C10 `Verified` match in boundary JSON: spans are UTF-16 into `original_line` (C18).
#[derive(Debug, PartialEq, Eq, Serialize)]
struct BoundaryVerified {
    tier: Tier,
    spans: Vec<Utf16Span>,
    evidence: Vec<Evidence>,
}

fn boundary_token(original: &str, t: tamil_core::Token) -> BoundaryToken {
    BoundaryToken {
        text: t.text,
        script: t.script,
        span: Utf16Span {
            start: span::bytes_to_utf16(original, t.start),
            end: span::bytes_to_utf16(original, t.end),
            unit: "utf16",
        },
    }
}

/// Tokenizes `original` and converts both byte endpoints of every token to
/// UTF-16 against `original` (not the normalized text). Overlapping spans
/// (CR-9) pass through unchanged.
fn boundary_tokens(original: &str, v: RulesVersion) -> Vec<BoundaryToken> {
    tamil_core::tokenize(original, v)
        .into_iter()
        .map(|t| boundary_token(original, t))
        .collect()
}

fn boundary_plan(plan: QueryPlan) -> BoundaryQueryPlan {
    let tokens = plan
        .tokens
        .into_iter()
        .map(|t| boundary_token(&plan.original, t))
        .collect();
    BoundaryQueryPlan {
        rules_version: plan.rules_version,
        original: plan.original,
        normalized: plan.normalized,
        scripts: plan.scripts,
        tokens,
        tamil_only: plan.tamil_only,
        literal: plan.literal,
        compact_patterns: plan.compact_patterns,
        skeleton_variants: plan.skeleton_variants,
        fragments: plan.fragments,
        stats_song_count: plan.stats_song_count,
        fuzzy_enabled: plan.fuzzy_enabled,
        accept_threshold: plan.accept_threshold,
    }
}

fn boundary_verified(original_line: &str, v: Verified) -> BoundaryVerified {
    BoundaryVerified {
        tier: v.tier,
        spans: v
            .spans
            .into_iter()
            .map(|s| Utf16Span {
                start: span::bytes_to_utf16(original_line, s.start),
                end: span::bytes_to_utf16(original_line, s.end),
                unit: "utf16",
            })
            .collect(),
        evidence: v.evidence,
    }
}

/// Errors the adapter adds to `AnalysisError` (C12, T3.7).
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code")]
enum AdapterError {
    InvalidInput { message: String },
}

/// Every error an export can return. Each variant serializes through its own
/// `code`-tagged serializer, so the wire shape is exactly C12.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
enum WasmError {
    Analysis(AnalysisError),
    Adapter(AdapterError),
}

impl From<AnalysisError> for WasmError {
    fn from(e: AnalysisError) -> Self {
        WasmError::Analysis(e)
    }
}

fn invalid_input(message: impl Into<String>) -> WasmError {
    WasmError::Adapter(AdapterError::InvalidInput {
        message: message.into(),
    })
}

fn text_arg(val: &JsValue, name: &str) -> Result<String, WasmError> {
    val.as_string()
        .ok_or_else(|| invalid_input(format!("{name} must be a string")))
}

/// A JS number that is an integer in `0..=u32::MAX`.
///
/// Only `as_f64` inspects the value: it reads a primitive number and never
/// runs JS code, so cyclic arrays, revoked proxies and throwing getters
/// cannot make the export throw (C12).
fn u32_arg(val: &JsValue, message: &'static str) -> Result<u32, WasmError> {
    let x = val.as_f64().ok_or_else(|| invalid_input(message))?;
    if !(x.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&x)) {
        return Err(invalid_input(message));
    }
    // Exact: x is an integer in u32 range, checked above.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    Ok(x as u32)
}

fn version_arg(version: &JsValue) -> Result<RulesVersion, WasmError> {
    let n = u32_arg(version, "version must be an unsigned 32-bit integer")?;
    Ok(RulesVersion::try_from(n)?)
}

/// Tests `Array.isArray(v)` through `Reflect.apply` (`catch`-annotated), so a
/// revoked proxy or a proxy wrapping a revoked proxy returns `InvalidInput`
/// instead of throwing an uncaught `TypeError`.
fn is_js_array(v: &JsValue) -> Result<bool, WasmError> {
    let array_ctor = js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("Array"))
        .map_err(|_| invalid_input("could not resolve Array constructor"))?;
    let is_array = js_sys::Reflect::get(&array_ctor, &JsValue::from_str("isArray"))
        .map_err(|_| invalid_input("could not resolve Array.isArray"))?;
    if !is_array.is_function() {
        return Err(invalid_input("Array.isArray is not a function"));
    }
    let fn_ref: &js_sys::Function = is_array.unchecked_ref();
    let args = js_sys::Array::of1(v);
    let res = js_sys::Reflect::apply(fn_ref, &JsValue::UNDEFINED, &args)
        .map_err(|_| invalid_input("could not inspect JS value"))?;
    res.as_bool()
        .ok_or_else(|| invalid_input("Array.isArray did not return a boolean"))
}

/// Only descend into containers permitted by C8/C10. This bounds recursion
/// even for cyclic input and avoids expanding a shared JS subtree as JSON in
/// a scalar position. Serde checks field names, required values and types.
/// Unlisted fields are scalar, including all string enums.
#[derive(Clone, Copy)]
enum Shape {
    Scalar,
    Array(&'static Shape),
    TermPair,
    Object(&'static [(&'static str, Shape)]),
}

const RECORD: Shape = Shape::Object(&[]);
const STATS: Shape = Shape::Object(&[("terms", Shape::Array(&Shape::TermPair))]);
const VARIANTS: Shape = Shape::Array(&Shape::Object(&[(
    "tokens",
    Shape::Array(&Shape::Object(&[("source_tokens", RECORD)])),
)]));
const PLAN: Shape = Shape::Object(&[
    ("scripts", Shape::Array(&Shape::Scalar)),
    ("tokens", Shape::Array(&Shape::Object(&[("span", RECORD)]))),
    ("fragments", Shape::Array(&RECORD)),
    ("compact_patterns", VARIANTS),
    ("skeleton_variants", VARIANTS),
]);
const CANDIDATES: Shape = Shape::Array(&Shape::Object(&[
    ("keys", RECORD),
    ("alias", Shape::Object(&[("span", RECORD)])),
]));

/// Converts a `JsValue` into a `serde_json::Value` without ever throwing.
///
/// - `undefined`, `BigInt`, `Symbol`, functions, floats, `NaN`, `±Infinity`,
///   and integers outside `±(2^53 - 1)` return `InvalidInput`.
/// - Strings use `JsValue::as_string`, which replaces lone UTF-16 surrogates
///   with U+FFFD (keeping UTF-16 lengths identical).
/// - Objects and arrays are traversed exclusively via `catch`-annotated
///   `js_sys::Reflect` functions. Caught JS errors are never stringified.
fn js_to_json(v: &JsValue, shape: Shape) -> Result<Value, WasmError> {
    if v.is_null() {
        return Ok(Value::Null);
    }
    if v.is_undefined() {
        return Err(invalid_input("unexpected undefined value"));
    }
    if let Some(b) = v.as_bool() {
        return Ok(Value::Bool(b));
    }
    if let Some(s) = v.as_string() {
        return Ok(Value::String(s));
    }
    if let Some(x) = v.as_f64() {
        #[allow(clippy::cast_precision_loss)]
        const MAX_SAFE_F64: f64 = MAX_SAFE_INTEGER as f64;
        if !(x.is_finite() && x.fract() == 0.0 && (-MAX_SAFE_F64..=MAX_SAFE_F64).contains(&x)) {
            return Err(invalid_input(
                "numbers must be safe integers within ±(2^53 - 1)",
            ));
        }
        #[allow(clippy::cast_possible_truncation)]
        let n = x as i64;
        return Ok(if let Ok(u) = u64::try_from(n) {
            Value::from(u)
        } else {
            Value::from(n)
        });
    }
    if !v.is_object() {
        return Err(invalid_input("unsupported JS value type"));
    }

    if matches!(shape, Shape::Scalar) {
        return Err(invalid_input("expected a scalar value"));
    }
    if is_js_array(v)? {
        let len_js = js_sys::Reflect::get(v, &JsValue::from_str("length"))
            .map_err(|_| invalid_input("could not read array length"))?;
        let len = u32_arg(&len_js, "invalid array length")?;
        if len > MAX_ARRAY_LEN {
            return Err(invalid_input("array is too long"));
        }
        let item = match shape {
            Shape::Array(item) => *item,
            Shape::TermPair if len == 2 => Shape::Scalar,
            _ => return Err(invalid_input("unexpected array or invalid term pair")),
        };
        // A sparse or proxied array's length need not reflect its contents.
        let mut items = Vec::new();
        for i in 0..len {
            let elem = js_sys::Reflect::get_u32(v, i)
                .map_err(|_| invalid_input("could not read array element"))?;
            items.push(js_to_json(&elem, item)?);
        }
        return Ok(Value::Array(items));
    }

    let Shape::Object(fields) = shape else {
        return Err(invalid_input("expected an array"));
    };
    let keys =
        js_sys::Reflect::own_keys(v).map_err(|_| invalid_input("could not inspect object keys"))?;
    if keys.length() > MAX_ARRAY_LEN {
        return Err(invalid_input("object has too many properties"));
    }
    let obj_ref: &js_sys::Object = v.unchecked_ref();
    let enumerable_key = JsValue::from_str("enumerable");
    let mut map = Map::new();
    for i in 0..keys.length() {
        let key = keys.get(i);
        // Symbol keys are ignored, matching Object.keys / JSON semantics.
        let Some(key_str) = key.as_string() else {
            continue;
        };
        let desc = js_sys::Reflect::get_own_property_descriptor(obj_ref, &key)
            .map_err(|_| invalid_input("could not inspect property descriptor"))?;
        if desc.is_undefined() || !desc.is_object() {
            continue;
        }
        let is_enum = js_sys::Reflect::get(&desc, &enumerable_key)
            .map_err(|_| invalid_input("could not inspect property enumerability"))?;
        if !is_enum.as_bool().unwrap_or(false) {
            continue;
        }
        let val = js_sys::Reflect::get(v, &key)
            .map_err(|_| invalid_input("could not read object property"))?;
        let field = fields
            .iter()
            .find(|(name, _)| *name == key_str)
            .map_or(Shape::Scalar, |(_, field)| *field);
        map.insert(key_str, js_to_json(&val, field)?);
    }
    Ok(Value::Object(map))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct WireTermStats {
    song_count: u32,
    terms: Vec<(String, u32)>,
}

fn parse_stats_arg(stats: &JsValue) -> Result<WireTermStats, WasmError> {
    parse_stats_value(js_to_json(stats, STATS)?)
}

fn parse_stats_value(val: Value) -> Result<WireTermStats, WasmError> {
    if !val.is_object() {
        return Err(invalid_input("stats must be an object"));
    }
    serde_json::from_value::<WireTermStats>(val)
        .map_err(|e| invalid_input(format!("invalid TermStats: {e}")))
}

fn parse_lines_arg(lines: &JsValue) -> Result<Vec<String>, WasmError> {
    let val = js_to_json(lines, Shape::Array(&Shape::Scalar))?;
    serde_json::from_value::<Vec<String>>(val)
        .map_err(|e| invalid_input(format!("lines must be an array of strings: {e}")))
}

fn parse_plan_arg(plan_json: &JsValue) -> Result<QueryPlan, WasmError> {
    parse_plan_value(js_to_json(plan_json, PLAN)?)
}

/// Validates and converts a `QueryPlan` JSON value (accepting `"byte"` or
/// `"utf16"` token spans per C12) into the native Rust `QueryPlan`.
fn parse_plan_value(mut val: Value) -> Result<QueryPlan, WasmError> {
    let obj = val
        .as_object_mut()
        .ok_or_else(|| invalid_input("plan must be an object"))?;
    let original = obj
        .get("original")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_input("plan.original must be a string"))?
        .to_owned();

    let tokens = obj
        .get_mut("tokens")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| invalid_input("plan.tokens must be an array"))?;
    for tok in tokens {
        let tok_obj = tok
            .as_object_mut()
            .ok_or_else(|| invalid_input("token must be an object"))?;
        let span_obj = tok_obj
            .get_mut("span")
            .and_then(Value::as_object_mut)
            .ok_or_else(|| invalid_input("token.span must be an object"))?;
        let (raw_start, raw_end, unit) = extract_span_fields(span_obj, "token.span")?;
        let start = usize::try_from(raw_start)
            .map_err(|_| invalid_input("token.span.start is out of bounds"))?;
        let end = usize::try_from(raw_end)
            .map_err(|_| invalid_input("token.span.end is out of bounds"))?;
        let (byte_start, byte_end) = match unit.as_str() {
            "byte" => {
                if start > end
                    || !original.is_char_boundary(start)
                    || !original.is_char_boundary(end)
                {
                    return Err(invalid_input(
                        "token byte span must satisfy start <= end and lie on char boundaries",
                    ));
                }
                (start, end)
            }
            "utf16" => {
                let b_start = span::utf16_to_bytes(&original, start).ok_or_else(|| {
                    invalid_input("token utf16 span start is out of bounds or mid-surrogate")
                })?;
                let b_end = span::utf16_to_bytes(&original, end).ok_or_else(|| {
                    invalid_input("token utf16 span end is out of bounds or mid-surrogate")
                })?;
                if b_start > b_end {
                    return Err(invalid_input("token utf16 span end precedes start"));
                }
                (b_start, b_end)
            }
            _ => {
                return Err(invalid_input(
                    "token.span.unit must be \"byte\" or \"utf16\"",
                ));
            }
        };
        span_obj.insert("start".to_owned(), Value::from(byte_start));
        span_obj.insert("end".to_owned(), Value::from(byte_end));
        span_obj.insert("unit".to_owned(), Value::from("byte"));
    }

    let plan = serde_json::from_value::<QueryPlan>(val)
        .map_err(|e| invalid_input(format!("invalid QueryPlan: {e}")))?;
    RulesVersion::try_from(plan.rules_version)?;
    Ok(plan)
}

fn parse_candidates_arg(candidates: &JsValue) -> Result<Vec<Candidate>, WasmError> {
    parse_candidates_value(js_to_json(candidates, CANDIDATES)?)
}

/// Validates and converts a `Candidate[]` JSON value into native Rust
/// `Candidate`s (C12).
///
/// Alias spans accept `"byte"` or `"utf16"`. A `"byte"` alias span passes
/// through unchanged; an unconvertible `"utf16"` offset becomes
/// `original_text.len() + 1` so C10 ignores it without rejecting the call.
/// Any unit other than `"byte"` or `"utf16"` gives `InvalidInput`.
fn parse_candidates_value(mut val: Value) -> Result<Vec<Candidate>, WasmError> {
    let arr = val
        .as_array_mut()
        .ok_or_else(|| invalid_input("candidates must be an array"))?;
    for cand in arr {
        let cand_obj = cand
            .as_object_mut()
            .ok_or_else(|| invalid_input("candidate must be an object"))?;
        let original_text = cand_obj
            .get("original_text")
            .and_then(Value::as_str)
            .ok_or_else(|| invalid_input("candidate.original_text must be a string"))?
            .to_owned();
        let invalid_offset = original_text.len().saturating_add(1);

        match cand_obj.get_mut("alias") {
            None => return Err(invalid_input("candidate missing required field alias")),
            Some(Value::Null) => {}
            Some(Value::Object(alias_obj)) => {
                let span_obj = alias_obj
                    .get_mut("span")
                    .and_then(Value::as_object_mut)
                    .ok_or_else(|| invalid_input("candidate.alias.span must be an object"))?;
                let (raw_start, raw_end, unit) =
                    extract_span_fields(span_obj, "candidate.alias.span")?;
                let (byte_start, byte_end) = match unit.as_str() {
                    "byte" => (
                        usize::try_from(raw_start).unwrap_or(invalid_offset),
                        usize::try_from(raw_end).unwrap_or(invalid_offset),
                    ),
                    "utf16" => {
                        let b_start = usize::try_from(raw_start)
                            .ok()
                            .and_then(|u| span::utf16_to_bytes(&original_text, u))
                            .unwrap_or(invalid_offset);
                        let b_end = usize::try_from(raw_end)
                            .ok()
                            .and_then(|u| span::utf16_to_bytes(&original_text, u))
                            .unwrap_or(invalid_offset);
                        (b_start, b_end)
                    }
                    _ => {
                        return Err(invalid_input(
                            "candidate.alias.span.unit must be \"byte\" or \"utf16\"",
                        ));
                    }
                };
                span_obj.insert("start".to_owned(), Value::from(byte_start));
                span_obj.insert("end".to_owned(), Value::from(byte_end));
                span_obj.insert("unit".to_owned(), Value::from("byte"));
            }
            Some(_) => {
                return Err(invalid_input("candidate.alias must be an object or null"));
            }
        }
    }

    serde_json::from_value::<Vec<Candidate>>(val)
        .map_err(|e| invalid_input(format!("invalid candidates: {e}")))
}

/// Reads exact keys `{start: u64, end: u64, unit: String}` from a span object,
/// rejecting missing or unknown fields.
fn extract_span_fields(
    span_obj: &Map<String, Value>,
    label: &str,
) -> Result<(u64, u64, String), WasmError> {
    if span_obj.len() != 3 {
        return Err(invalid_input(format!(
            "{label} must have exact fields start, end and unit"
        )));
    }
    let start = span_obj
        .get("start")
        .and_then(Value::as_u64)
        .ok_or_else(|| invalid_input(format!("{label}.start must be a non-negative integer")))?;
    let end = span_obj
        .get("end")
        .and_then(Value::as_u64)
        .ok_or_else(|| invalid_input(format!("{label}.end must be a non-negative integer")))?;
    let unit = span_obj
        .get("unit")
        .and_then(Value::as_str)
        .ok_or_else(|| invalid_input(format!("{label}.unit must be a string")))?
        .to_owned();
    Ok((start, end, unit))
}

#[derive(Serialize)]
struct OkEnvelope<'a, T> {
    ok: bool,
    value: &'a T,
}

#[derive(Serialize)]
struct ErrEnvelope<'a> {
    ok: bool,
    error: &'a WasmError,
}

fn to_js<T: Serialize>(v: &T) -> Result<JsValue, serde_wasm_bindgen::Error> {
    v.serialize(&serde_wasm_bindgen::Serializer::json_compatible())
}

fn error_to_js(error: &WasmError) -> Result<JsValue, serde_wasm_bindgen::Error> {
    to_js(&ErrEnvelope { ok: false, error })
}

/// The C12 envelope. Serializing these plain structs cannot fail in
/// practice; if it ever did, the failure is reported as `InvalidInput`.
fn envelope<T: Serialize>(result: Result<T, WasmError>) -> JsValue {
    let out = match &result {
        Ok(value) => to_js(&OkEnvelope { ok: true, value }),
        Err(error) => error_to_js(error),
    };
    out.or_else(|e| error_to_js(&invalid_input(format!("could not serialize result: {e}"))))
        .unwrap_or(JsValue::NULL)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn span(start: usize, end: usize) -> Utf16Span {
        Utf16Span {
            start,
            end,
            unit: "utf16",
        }
    }

    // C4 golden: `முத்தைத்தரு` is UTF-16 [0, 11); `முத்தைத்தரு பத்தித்` is [0, 19).
    #[test]
    fn golden_line_spans_are_utf16() {
        let t = boundary_tokens("முத்தைத்தரு பத்தித் திருநகை", RulesVersion::V1);
        assert_eq!(t[0].span, span(0, 11));
        assert_eq!(t[1].span, span(12, 19));
    }

    // C2 step 6 trims two leading spaces; the span still indexes the original.
    #[test]
    fn spans_index_the_original_text() {
        let t = boundary_tokens("  தமிழ்", RulesVersion::V1);
        assert_eq!(t.len(), 1);
        assert_eq!(t[0].span, span(2, 7));
    }

    // CR-9: `a` U+0BCD U+0301 is one NFC group; `á` and the stray pulli share
    // provenance, so the two tokens have the same span.
    #[test]
    fn overlapping_spans_are_kept() {
        let t = boundary_tokens("a\u{0BCD}\u{0301}", RulesVersion::V1);
        assert_eq!(t.len(), 2);
        assert_eq!((t[0].script, t[1].script), (Script::Latin, Script::Tamil));
        assert_eq!(t[0].span, span(0, 3));
        assert_eq!(t[1].span, span(0, 3));
    }

    // C4: U+11FC0 is Other and takes two UTF-16 units.
    #[test]
    fn supplementary_scalars_count_two_units() {
        let t = boundary_tokens("\u{11FC0}த", RulesVersion::V1);
        assert_eq!(t[0].span, span(0, 2));
        assert_eq!(t[1].span, span(2, 3));
    }

    #[test]
    fn bundle_sha256_is_64_lowercase_hex_chars() {
        let s = bundle_sha256();
        assert_eq!(s.len(), 64);
        assert!(s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
    }

    #[test]
    fn plan_round_trips_from_boundary_utf16_and_native_byte_json() {
        let native =
            tamil_search::plan_query("\u{11FC0} முத்தை தரு", RulesVersion::V1, &TermStats::empty())
                .unwrap();
        let native_json = serde_json::to_value(&native).unwrap();
        assert_eq!(parse_plan_value(native_json).unwrap(), native);

        let boundary_json = serde_json::to_value(boundary_plan(native.clone())).unwrap();
        assert_eq!(boundary_json["tokens"][0]["span"]["unit"], "utf16");
        assert_eq!(boundary_json["tokens"][0]["span"]["start"], 3);
        assert_eq!(parse_plan_value(boundary_json).unwrap(), native);
    }

    #[test]
    fn plan_rejects_bad_unit_and_mid_surrogate_utf16_offset() {
        let plan = tamil_search::plan_query("\u{11FC0} தரு", RulesVersion::V1, &TermStats::empty())
            .unwrap();
        let base = serde_json::to_value(boundary_plan(plan)).unwrap();

        let mut bad_unit = base.clone();
        bad_unit["tokens"][0]["span"]["unit"] = Value::from("scalar");
        assert!(parse_plan_value(bad_unit).is_err());

        let mut mid_surrogate = base;
        mid_surrogate["tokens"][0]["span"]["start"] = Value::from(1);
        assert!(parse_plan_value(mid_surrogate).is_err());
    }

    #[test]
    fn candidate_alias_span_converts_utf16_and_clamps_invalid_utf16_to_len_plus_one() {
        let cand_json: Value = serde_json::from_str(
            r#"[{
                "line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
                "original_text": "\u{11FC0}த" ,
                "keys": {"normalized": "த", "compact_ascii": "ta", "roman_key": "tha", "roman_skeleton": "ta"},
                "branch": "e", "skeleton_distance_bp": null, "variant_index": null,
                "alias": {"alias_id": 9, "span": {"start": 2, "end": 3, "unit": "utf16"}, "matched_by": "skeleton"}
            }]"#.replace(r"\u{11FC0}", "\u{11FC0}").as_str(),
        )
        .unwrap();
        let parsed = parse_candidates_value(cand_json.clone()).unwrap();
        assert_eq!(parsed[0].alias.as_ref().unwrap().span.start, 4);
        assert_eq!(parsed[0].alias.as_ref().unwrap().span.end, 7);

        // Mid-surrogate UTF-16 offset 1 on 7-byte "\u{11FC0}த" becomes len + 1 = 8, not an error.
        let mut bad_utf16 = cand_json.clone();
        bad_utf16[0]["alias"]["span"]["start"] = Value::from(1);
        let clamped = parse_candidates_value(bad_utf16).unwrap();
        assert_eq!(clamped[0].alias.as_ref().unwrap().span.start, 8);
        assert_eq!(clamped[0].alias.as_ref().unwrap().span.end, 7);

        // Unknown unit on alias span DOES fail with InvalidInput (C12).
        let mut bad_unit = cand_json;
        bad_unit[0]["alias"]["span"]["unit"] = Value::from("scalar");
        assert!(parse_candidates_value(bad_unit).is_err());
    }
}
