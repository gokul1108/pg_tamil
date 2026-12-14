//! Document keys and song terms (C9).

use std::collections::BTreeSet;

use tamil_core::{AnalysisError, RulesVersion, Script, normalize, tokenize};

use crate::{compact_ascii, roman_key, roman_skeleton};

/// Max document line, in bytes of the original UTF-8 input (C1).
const MAX_LINE_BYTES: usize = 4096;
/// Max document (song), in bytes of the original UTF-8 input (C1).
const MAX_SONG_BYTES: usize = 65_536;
/// Max term length for `term_stats`, in bytes of the normalized token (C1).
const MAX_TERM_BYTES: usize = 512;

/// The stored keys of one document line (C9). Native JSON is the four
/// fields as a flat object (C18 `Candidate.keys`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LineKeys {
    /// C2 search normalization of the line.
    pub normalized: String,
    /// C5 `compact_ascii` of `normalized`.
    pub compact_ascii: String,
    /// C6 `roman_key` of `normalized`.
    pub roman_key: String,
    /// C7 `roman_skeleton` of `roman_key`.
    pub roman_skeleton: String,
}

/// The four keys of a document line (C9).
///
/// Fails with `InputTooLarge` when `line` is over 4,096 bytes (C1), counted
/// on the original input before normalization. Never panics.
pub fn line_keys(line: &str, v: RulesVersion) -> Result<LineKeys, AnalysisError> {
    if line.len() > MAX_LINE_BYTES {
        return Err(AnalysisError::InputTooLarge { bytes: line.len() });
    }
    let normalized = normalize(line, v).text;
    let compact_ascii = compact_ascii(&normalized);
    let roman_key = roman_key(&normalized);
    let roman_skeleton = roman_skeleton(&roman_key);
    Ok(LineKeys {
        normalized,
        compact_ascii,
        roman_key,
        roman_skeleton,
    })
}

/// The normalized Tamil tokens of a song's lyric lines (C9).
///
/// Every C4 Tamil token is taken (C8's searchability filter does not apply),
/// except tokens whose normalized text is over 512 bytes (C1). The result is
/// deduplicated and sorted by scalar order, which for UTF-8 is byte order.
///
/// Fails with `InputTooLarge` when the lines total more than 65,536 bytes of
/// original input (C1). Never panics.
pub fn song_terms(lines: &[&str], v: RulesVersion) -> Result<Vec<String>, AnalysisError> {
    let bytes = lines
        .iter()
        .fold(0usize, |total, line| total.saturating_add(line.len()));
    if bytes > MAX_SONG_BYTES {
        return Err(AnalysisError::InputTooLarge { bytes });
    }
    let terms: BTreeSet<String> = lines
        .iter()
        .flat_map(|line| tokenize(line, v))
        .filter(|t| t.script == Script::Tamil && t.text.len() <= MAX_TERM_BYTES)
        .map(|t| t.text)
        .collect();
    Ok(terms.into_iter().collect())
}
