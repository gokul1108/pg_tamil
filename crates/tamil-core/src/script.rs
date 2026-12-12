//! Script classes (C4).

use serde::{Deserialize, Serialize};

/// The script class of a scalar or token (C4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Script {
    Tamil,
    Latin,
    Digit,
    TamilDigit,
    Punct,
    Space,
    Other,
}
