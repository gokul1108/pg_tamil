//! Errors as SQL sees them (C12, T6.1).

use std::collections::BTreeMap;

use pgrx::pg_sys::panic::ErrorReport;
use pgrx::prelude::*;
use serde_json::Value;
use tamil_core::{AnalysisError, RulesVersion};

/// Everything a function can raise. Always SQLSTATE 22023.
pub enum SqlError {
    Analysis(AnalysisError),
    /// A value that the SQL types let through: a negative version, an unknown
    /// profile or `jsonb` of the wrong shape. The WASM adapter uses the same
    /// code (C12).
    InvalidInput(String),
}

impl From<AnalysisError> for SqlError {
    fn from(e: AnalysisError) -> Self {
        SqlError::Analysis(e)
    }
}

/// The longest message in bytes. serde quotes names and values of the input,
/// which can be very large, and errors end up in the server log.
const MAX_MESSAGE: usize = 300;

pub fn invalid(message: impl Into<String>) -> SqlError {
    let mut message = message.into();
    if message.len() > MAX_MESSAGE {
        message.truncate(message.floor_char_boundary(MAX_MESSAGE));
        message.push('…');
    }
    SqlError::InvalidInput(message)
}

/// Returns the value, or raises `<Code>: <text>` with the C12 error object as
/// canonical JSON in `DETAIL`.
pub fn or_raise<T>(result: Result<T, SqlError>) -> T {
    let (object, text) = match result {
        Ok(value) => return value,
        Err(SqlError::Analysis(e)) => (serde_json::to_value(&e).unwrap_or_default(), e.to_string()),
        Err(SqlError::InvalidInput(m)) => {
            (serde_json::json!({"code": "InvalidInput", "message": m}), m)
        }
    };
    // A sorted map: canonical whatever serde_json features pgrx turns on.
    let fields: BTreeMap<&String, &Value> = object.as_object().into_iter().flatten().collect();
    let detail = serde_json::to_string(&fields).unwrap_or_default();
    let code = object["code"].as_str().unwrap_or("InvalidInput");
    ErrorReport::new(
        PgSqlErrorCode::ERRCODE_INVALID_PARAMETER_VALUE,
        format!("{code}: {text}"),
        "pg_tamil",
    )
    .set_detail(detail)
    .report(PgLogLevel::ERROR);
    unreachable!("ERROR does not return")
}

/// Rules version of an SQL `integer`.
pub fn version(raw: i32) -> Result<RulesVersion, SqlError> {
    let raw = u32::try_from(raw).map_err(|_| invalid("version must not be negative"))?;
    Ok(RulesVersion::try_from(raw)?)
}

/// `literature` is the only profile in version 1 (plan §3).
pub fn profile(name: &str) -> Result<(), SqlError> {
    if name == "literature" {
        Ok(())
    } else {
        Err(invalid("unknown profile; use \"literature\""))
    }
}
