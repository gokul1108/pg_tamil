//! Rules bundle, rules version 1 (C13).
//!
//! The bundle is embedded with `include_str!`. `build.rs` parses and checks
//! it, then generates [`BUNDLE`] and [`BUNDLE_SHA256`], so nothing here can
//! fail at run time.

/// The exact text of `resources/rules/v1/bundle.toml`.
pub const BUNDLE_TOML: &str = include_str!("../../../resources/rules/v1/bundle.toml");

/// One bidirectional spelling pair (C8, C13). A pattern ending in `$` is
/// anchored at the end of the token; both patterns of a pair are anchored,
/// or neither is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SpellingPair {
    pub from: &'static str,
    pub to: &'static str,
    pub cost: u16,
}

/// The values of the rules bundle (C13).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bundle {
    pub version: u32,
    pub profile: &'static str,
    pub unicode_version: &'static str,
    pub spelling_pairs: &'static [SpellingPair],
    pub accept_threshold: u16,
    pub short_query_threshold: u16,
}

include!(concat!(env!("OUT_DIR"), "/bundle.rs"));
