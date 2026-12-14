//! Analysis errors (C12).

use core::fmt;

/// Every error a public analysis function can return (C12).
///
/// Serializes to the C12 wire shape shared by every adapter: the PascalCase
/// variant name under `code`, then the variant's snake_case fields, for
/// example `{"code":"QueryTooLong","scalars":201}`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "code")]
pub enum AnalysisError {
    /// No searchable Tamil or Latin token after normalization (C1).
    EmptyQuery,
    /// Query longer than 200 scalars after trimming (C1).
    QueryTooLong { scalars: usize },
    /// Document line over 4,096 bytes or song over 65,536 bytes (C1).
    InputTooLarge { bytes: usize },
    /// A rules version other than 1 (C1).
    UnknownRulesVersion { version: u32 },
    /// Term statistics that fail validation (C10).
    StatsInvalid,
}

impl fmt::Display for AnalysisError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AnalysisError::EmptyQuery => f.write_str("query has no searchable token"),
            AnalysisError::QueryTooLong { scalars } => {
                write!(f, "query is too long: {scalars} scalars")
            }
            AnalysisError::InputTooLarge { bytes } => {
                write!(f, "input is too large: {bytes} bytes")
            }
            AnalysisError::UnknownRulesVersion { version } => {
                write!(f, "unknown rules version {version}")
            }
            AnalysisError::StatsInvalid => f.write_str("term statistics are invalid"),
        }
    }
}

impl std::error::Error for AnalysisError {}
