//! Rules version (C1).

use crate::AnalysisError;

/// A supported rules version. Only version 1 exists (C1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct RulesVersion(u32);

impl RulesVersion {
    /// Rules version 1.
    pub const V1: RulesVersion = RulesVersion(1);
}

impl TryFrom<u32> for RulesVersion {
    type Error = AnalysisError;

    fn try_from(version: u32) -> Result<Self, Self::Error> {
        match version {
            1 => Ok(RulesVersion::V1),
            _ => Err(AnalysisError::UnknownRulesVersion { version }),
        }
    }
}

impl From<RulesVersion> for u32 {
    fn from(v: RulesVersion) -> u32 {
        v.0
    }
}
