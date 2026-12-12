//! `tamil-core`: deterministic Tamil text analysis (contracts C1–C4, C12).
//!
//! No public function in this crate panics on any `&str` input (C12).

mod error;
mod script;
mod version;

pub use error::AnalysisError;
pub use script::Script;
pub use version::RulesVersion;
