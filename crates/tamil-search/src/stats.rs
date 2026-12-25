//! Term statistics (C10).

use std::collections::BTreeMap;
use std::fmt;

use serde::de::{self, Deserialize, Deserializer};
use serde::ser::{Serialize, SerializeStruct, Serializer};
use tamil_core::{AnalysisError, RulesVersion, normalize};

use crate::{roman_key, roman_skeleton};

/// The idf of a term absent from the statistics, or of any term when N = 0.
const IDF_MAX_BP: u64 = 10_000;

/// A share of fewer songs than this says nothing about how common a term is
/// (C1). With 1 to 4 songs every term would be in more than 20% of them.
pub(crate) const MIN_COMMON_SONGS: u32 = 5;

/// Song-level document frequencies keyed by term skeleton (C10).
///
/// Holds N (the song count), the `(term, df)` pairs as given (for the native
/// JSON), and for each distinct skeleton the largest df among the terms that
/// share it. All arithmetic is integer (`u64`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TermStats {
    song_count: u32,
    terms: Vec<(String, u32)>,
    max_df_by_skeleton: BTreeMap<String, u32>,
}

impl TermStats {
    /// Statistics with N = 0: every idf is 10000 and nothing is ubiquitous.
    pub fn empty() -> Self {
        TermStats {
            song_count: 0,
            terms: Vec::new(),
            max_df_by_skeleton: BTreeMap::new(),
        }
    }

    /// Builds statistics from N and `(term, df)` pairs (C10).
    ///
    /// Each term is normalized (C2) and keyed by
    /// `roman_skeleton(roman_key(term))`. Returns `StatsInvalid` when any df
    /// is 0 or exceeds N. Never panics.
    pub fn new(song_count: u32, terms: Vec<(String, u32)>) -> Result<Self, AnalysisError> {
        Self::new_polled(song_count, terms, &mut || {})
    }

    /// [`TermStats::new`], calling `poll` before the work on each term, like
    /// `rank_polled`. `poll` cannot change the result.
    #[doc(hidden)]
    pub fn new_polled(
        song_count: u32,
        terms: Vec<(String, u32)>,
        poll: &mut dyn FnMut(),
    ) -> Result<Self, AnalysisError> {
        let mut max_df_by_skeleton: BTreeMap<String, u32> = BTreeMap::new();
        for (term, df) in &terms {
            poll();
            let df = *df;
            if df == 0 || df > song_count {
                return Err(AnalysisError::StatsInvalid);
            }
            let normalized = normalize(term, RulesVersion::V1).text;
            let skeleton = roman_skeleton(&roman_key(&normalized));
            let entry = max_df_by_skeleton.entry(skeleton).or_insert(df);
            *entry = (*entry).max(df);
        }
        Ok(TermStats {
            song_count,
            terms,
            max_df_by_skeleton,
        })
    }

    /// N, the number of songs the statistics describe.
    pub fn song_count(&self) -> u32 {
        self.song_count
    }

    /// `10000 * (N - df) / N`, truncated, where df is the largest df among
    /// terms with this skeleton. 10000 when no term matches or N < 5.
    pub fn idf_bp(&self, token_skeleton: &str) -> u16 {
        let n = u64::from(self.song_count);
        let bp = match self.df(token_skeleton) {
            Some(df) if self.song_count >= MIN_COMMON_SONGS => {
                IDF_MAX_BP * n.saturating_sub(df) / n
            }
            _ => IDF_MAX_BP,
        };
        // bp <= 10000 because df >= 0; the fallback is unreachable.
        u16::try_from(bp).unwrap_or(u16::MAX)
    }

    /// Whether the skeleton's term is common: in at least 5 songs and in more
    /// than 20% of them (`5 * df > N`). Always false when no term matches.
    pub fn df_ratio_ubiquitous(&self, token_skeleton: &str) -> bool {
        self.df(token_skeleton)
            .is_some_and(|df| df >= u64::from(MIN_COMMON_SONGS) && 5 * df > self.song_count.into())
    }

    fn df(&self, token_skeleton: &str) -> Option<u64> {
        self.max_df_by_skeleton
            .get(token_skeleton)
            .map(|&df| u64::from(df))
    }
}

/// Native JSON (C10): `{"song_count": N, "terms": [[term, df], ...]}`, with the
/// terms exactly as given to `new`.
impl Serialize for TermStats {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("TermStats", 2)?;
        s.serialize_field("song_count", &self.song_count)?;
        s.serialize_field("terms", &self.terms)?;
        s.end()
    }
}

/// Reads only the C10 native JSON object and validates it through
/// [`TermStats::new`], so a df of 0 or above N is rejected.
impl<'de> Deserialize<'de> for TermStats {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Wire {
            song_count: u32,
            terms: Vec<(String, u32)>,
        }
        struct ObjectOnly;
        impl<'de> de::Visitor<'de> for ObjectOnly {
            type Value = Wire;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("a TermStats object")
            }
            fn visit_map<A: de::MapAccess<'de>>(self, map: A) -> Result<Wire, A::Error> {
                Wire::deserialize(de::value::MapAccessDeserializer::new(map))
            }
        }
        let w = deserializer.deserialize_map(ObjectOnly)?;
        TermStats::new(w.song_count, w.terms).map_err(de::Error::custom)
    }
}
