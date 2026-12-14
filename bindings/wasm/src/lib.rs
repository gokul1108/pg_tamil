//! WASM bindings: analysis exports (C2–C4, C12).
//!
//! Every export returns the C12 envelope and never throws: `{ok: true, value}`
//! or `{ok: false, error: {code, …snake_case fields}}`. Arguments arrive as
//! `JsValue` so that a wrong JS type becomes `InvalidInput` instead of being
//! coerced (a `u32` parameter would silently turn `2 ** 32 + 1` into `1`).
//!
//! A JS string with lone surrogates reaches Rust with each lone surrogate
//! replaced by U+FFFD. Both are one UTF-16 unit, so UTF-16 spans computed
//! against the Rust string index the caller's string unchanged.

use serde::Serialize;
use tamil_core::{AnalysisError, RulesVersion, Script, span};
use wasm_bindgen::prelude::*;

/// The rules version this build implements.
#[wasm_bindgen(js_name = rulesVersion)]
pub fn rules_version() -> u32 {
    u32::from(RulesVersion::V1)
}

/// SHA-256 of the rules bundle (C13). Empty until T3.4 adds the bundle.
#[wasm_bindgen(js_name = bundleSha256)]
pub fn bundle_sha256() -> String {
    String::new()
}

/// C2 search normalization: the normalized text.
#[wasm_bindgen]
pub fn normalize(text: JsValue, version: JsValue) -> JsValue {
    envelope(text_arg(&text).and_then(|text| {
        let v = version_arg(&version)?;
        Ok(tamil_core::normalize(&text, v).text)
    }))
}

/// C3 letters of already-normalized text: the texts of its `Letter` units.
#[wasm_bindgen]
pub fn letters(text: JsValue) -> JsValue {
    envelope(text_arg(&text).map(|text| {
        tamil_core::tamil_letters(&text)
            .into_iter()
            .map(str::to_owned)
            .collect::<Vec<_>>()
    }))
}

/// C4 tokens with boundary (UTF-16) spans into the original text.
#[wasm_bindgen]
pub fn tokenize(text: JsValue, version: JsValue) -> JsValue {
    envelope(text_arg(&text).and_then(|text| {
        let v = version_arg(&version)?;
        Ok(boundary_tokens(&text, v))
    }))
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

/// Tokenizes `original` and converts both byte endpoints of every token to
/// UTF-16 against `original` (not the normalized text). Overlapping spans
/// (CR-9) pass through unchanged.
fn boundary_tokens(original: &str, v: RulesVersion) -> Vec<BoundaryToken> {
    tamil_core::tokenize(original, v)
        .into_iter()
        .map(|t| BoundaryToken {
            text: t.text,
            script: t.script,
            span: Utf16Span {
                start: span::bytes_to_utf16(original, t.start),
                end: span::bytes_to_utf16(original, t.end),
                unit: "utf16",
            },
        })
        .collect()
}

/// Errors the adapter adds to `AnalysisError` (C12).
#[derive(Debug, Serialize)]
#[serde(tag = "code")]
enum AdapterError {
    InvalidInput { message: String },
}

/// Every error an export can return. Each variant serializes through its own
/// `code`-tagged serializer, so the wire shape is exactly C12.
#[derive(Debug, Serialize)]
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

fn text_arg(text: &JsValue) -> Result<String, WasmError> {
    text.as_string()
        .ok_or_else(|| invalid_input("text must be a string"))
}

/// A JS number that is an integer in `0..=u32::MAX`, then checked against
/// the supported rules versions (C1).
///
/// Only `as_f64` inspects the value: it reads a primitive number and never
/// runs JS code, so cyclic arrays, revoked proxies and throwing getters
/// cannot make the export throw (C12). The error message is fixed for the
/// same reason.
fn version_arg(version: &JsValue) -> Result<RulesVersion, WasmError> {
    const MESSAGE: &str = "version must be an unsigned 32-bit integer";
    let x = version.as_f64().ok_or_else(|| invalid_input(MESSAGE))?;
    if !(x.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(&x)) {
        return Err(invalid_input(MESSAGE));
    }
    // Exact: x is an integer in u32 range, checked above.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let n = x as u32;
    Ok(RulesVersion::try_from(n)?)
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
}
