//! `tamil-search`: keys, query plans and ranking (contracts C5–C10).

mod roman;
mod skeleton;

pub use roman::{roman_key, roman_key_indexed};
pub use skeleton::{roman_skeleton, roman_skeleton_indexed};
pub use tamil_core::RulesVersion;
