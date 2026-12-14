//! `tamil-core`: deterministic Tamil text analysis (contracts C1–C4, C12).
//!
//! No public function in this crate panics on any `&str` input (C12).

mod error;
mod inventory;
mod letters;
mod normalize;
mod offset_map;
mod script;
pub mod span;
mod tokenize;
mod version;

pub use error::AnalysisError;
pub use letters::{Diagnostic, Unit, UnitKind, letters, tamil_letters, tamil_letters_only};
pub use normalize::{Normalized, UNICODE_VERSION, normalize};
pub use offset_map::OffsetMap;
pub use script::Script;
pub use tokenize::{Token, tokenize, tokenize_normalized};
pub use version::RulesVersion;
