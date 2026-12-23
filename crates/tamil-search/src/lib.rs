//! `tamil-search`: keys, query plans and ranking (contracts C5–C10).

mod compact;
mod roman;
mod skeleton;

pub use compact::{CodeUnit, compact_ascii, compact_ascii_indexed};
pub use roman::{roman_key, roman_key_indexed};
pub use skeleton::{roman_skeleton, roman_skeleton_indexed};
pub use tamil_core::RulesVersion;

mod keys;
mod stats;

pub use keys::{LineKeys, line_keys, song_terms};
pub use stats::TermStats;
pub use tamil_core::AnalysisError;

mod bundle;
mod plan;

pub use bundle::{BUNDLE, BUNDLE_SHA256, BUNDLE_TOML, Bundle, SpellingPair};
pub use plan::{Fragment, QueryPlan, Variant, VariantKind, VariantToken, plan_query};
#[doc(hidden)]
pub use plan::{PlanWork, plan_query_with_work};
pub use tamil_core::{Script, Token};

mod align;
mod types;

pub use align::verify;
pub use types::{
    AliasHit, AliasMatch, Branch, ByteSpan, Candidate, Evidence, MatchKind, RankStatus, RankedLine,
    RankedSong, Ranking, Tier, Verified,
};

mod approx;
mod rank;
pub use rank::{approximate_charge, rank, rank_polled, rank_with_sources};
