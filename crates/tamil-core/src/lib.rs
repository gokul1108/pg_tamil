//! `tamil-core`: deterministic Tamil text analysis (contracts C1–C4, C12).
//!
//! No public function in this crate panics on any `&str` input (C12).

mod error;
mod normalize;
mod offset_map;
mod script;
mod version;

pub use error::AnalysisError;
pub use normalize::{Normalized, UNICODE_VERSION, normalize};
pub use offset_map::OffsetMap;
pub use script::Script;
pub use version::RulesVersion;
