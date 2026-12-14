//! C10 ranking and verification types, with their native JSON (C18).
//!
//! Field names and enum values are `snake_case`. `Option::None` is `null`.
//! Spans are bytes, written `{"start", "end", "unit": "byte"}`.

use core::fmt;
use core::ops::Range;

use serde::de::{self, Deserializer, MapAccess, Visitor};
use serde::ser::{SerializeStruct, Serializer};
use serde::{Deserialize, Serialize};

use crate::LineKeys;

/// For `#[serde(deserialize_with = "required")]` on an `Option` field: the
/// field must be present, with `null` for `None` (General conventions).
/// Without it, serde's derive would read an omitted field as `None`.
pub(crate) fn required<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

/// A half-open byte range into a text. Native JSON:
/// `{"start": n, "end": n, "unit": "byte"}`.
///
/// Deserialization accepts only that object form with `"unit": "byte"`. It
/// does not check `start <= end`: an alias span is never rejected on input,
/// because C10 ignores an invalid one (C12).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ByteSpan {
    pub start: usize,
    pub end: usize,
}

impl From<Range<usize>> for ByteSpan {
    fn from(r: Range<usize>) -> Self {
        ByteSpan {
            start: r.start,
            end: r.end,
        }
    }
}

impl From<ByteSpan> for Range<usize> {
    fn from(s: ByteSpan) -> Self {
        s.start..s.end
    }
}

impl PartialEq<Range<usize>> for ByteSpan {
    fn eq(&self, other: &Range<usize>) -> bool {
        self.start == other.start && self.end == other.end
    }
}

impl Serialize for ByteSpan {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("ByteSpan", 3)?;
        s.serialize_field("start", &self.start)?;
        s.serialize_field("end", &self.end)?;
        s.serialize_field("unit", "byte")?;
        s.end()
    }
}

impl<'de> Deserialize<'de> for ByteSpan {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(field_identifier, rename_all = "snake_case")]
        enum Field {
            Start,
            End,
            Unit,
        }

        struct SpanVisitor;

        impl<'de> Visitor<'de> for SpanVisitor {
            type Value = ByteSpan;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(r#"a span object {"start", "end", "unit": "byte"}"#)
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<ByteSpan, A::Error> {
                let mut start: Option<usize> = None;
                let mut end: Option<usize> = None;
                let mut unit: Option<String> = None;
                while let Some(key) = map.next_key::<Field>()? {
                    match key {
                        Field::Start => {
                            if start.is_some() {
                                return Err(de::Error::duplicate_field("start"));
                            }
                            start = Some(map.next_value()?);
                        }
                        Field::End => {
                            if end.is_some() {
                                return Err(de::Error::duplicate_field("end"));
                            }
                            end = Some(map.next_value()?);
                        }
                        Field::Unit => {
                            if unit.is_some() {
                                return Err(de::Error::duplicate_field("unit"));
                            }
                            unit = Some(map.next_value()?);
                        }
                    }
                }
                let start = start.ok_or_else(|| de::Error::missing_field("start"))?;
                let end = end.ok_or_else(|| de::Error::missing_field("end"))?;
                let unit = unit.ok_or_else(|| de::Error::missing_field("unit"))?;
                if unit != "byte" {
                    return Err(de::Error::invalid_value(
                        de::Unexpected::Str(&unit),
                        &"\"byte\"",
                    ));
                }
                Ok(ByteSpan { start, end })
            }
        }

        deserializer.deserialize_map(SpanVisitor)
    }
}

/// The candidate branch that produced a candidate (C15). JSON `"a"`..`"e"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Branch {
    A,
    B,
    C,
    D,
    E,
}

/// Which alias key matched. Compact wins if both did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AliasMatch {
    Compact,
    Skeleton,
}

/// An approved alias that matched a line (Branch E).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AliasHit {
    pub alias_id: i64,
    /// Bytes into the candidate's `original_text`.
    pub span: ByteSpan,
    pub matched_by: AliasMatch,
}

/// One candidate line, as the candidate executor returns it (C15).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Candidate {
    pub line_id: i64,
    pub song_id: i64,
    pub song_number: String,
    pub line_no: i32,
    pub source_revision: i32,
    pub original_text: String,
    pub keys: LineKeys,
    pub branch: Branch,
    /// Branch C only.
    #[serde(deserialize_with = "required")]
    pub skeleton_distance_bp: Option<u16>,
    /// Branch C only: an index into `plan.skeleton_variants`.
    #[serde(deserialize_with = "required")]
    pub variant_index: Option<usize>,
    /// Branch E only.
    #[serde(deserialize_with = "required")]
    pub alias: Option<AliasHit>,
}

/// Match tier. Tier order is the declaration order (best first).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tier {
    ExactOriginal,
    ExactNormalized,
    Compact,
    SandhiRule,
    Alias,
    Approximate,
}

/// Why a line matched. Emitted in declaration order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Evidence {
    LiteralSubstring,
    CompactSubstring,
    GeminationVariant,
    ElisionVariant,
    ApprovedAlias,
    OrderedTerms,
    RomanSkeleton,
    TokenCoverage,
    RareTerm,
}

/// The kind of match shown to the user, derived from the tier (C10).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MatchKind {
    Literal,
    Compact,
    Sandhi,
    Alias,
    Transliteration,
    CrossLine,
}

/// A verified-tier match of a plan against one line (C10 `verify`).
/// Spans are bytes into the original line: sorted, non-overlapping and
/// letter-aligned.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Verified {
    pub tier: Tier,
    pub spans: Vec<ByteSpan>,
    pub evidence: Vec<Evidence>,
}

/// One ranked line (C10). Spans are bytes into the candidate's
/// `original_text`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RankedLine {
    pub line_id: i64,
    pub song_id: i64,
    pub song_number: String,
    pub line_no: i32,
    pub source_revision: i32,
    pub tier: Tier,
    pub match_kind: MatchKind,
    pub score: u16,
    pub spans: Vec<ByteSpan>,
    pub evidence: Vec<Evidence>,
}

/// One ranked song (C10).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RankedSong {
    pub song_id: i64,
    pub song_number: String,
    pub score: u16,
    pub match_kind: MatchKind,
    pub supporting_line_ids: Vec<i64>,
    pub supporting_line_nos: Vec<i32>,
}

/// Whether any result reached the acceptance threshold.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RankStatus {
    Ok,
    NoConfidentMatch,
}

/// The output of `rank` (C10).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ranking {
    pub status: RankStatus,
    pub results: Vec<RankedLine>,
    pub songs: Vec<RankedSong>,
    pub suggestions: Vec<RankedLine>,
}
