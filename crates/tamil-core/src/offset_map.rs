//! Offset map from normalized text back to the original input (C2).

use core::ops::Range;

/// One output scalar: where it starts in the normalized text, and its
/// provenance (an interval of original bytes).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Entry {
    out: usize,
    start: usize,
    end: usize,
}

/// Maps byte offsets in normalized text to byte offsets in the original
/// input, by provenance (C2).
///
/// Provenance starts and ends are non-decreasing in output order, so the map
/// is monotonic. Every returned offset is a `char` boundary of the input.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct OffsetMap {
    entries: Vec<Entry>,
    text_len: usize,
}

impl OffsetMap {
    /// Builds a map from the output scalars, in order, with their
    /// provenances. `scalars` must produce exactly the normalized text.
    pub(crate) fn from_scalars<I>(scalars: I) -> (String, OffsetMap)
    where
        I: IntoIterator<Item = (char, usize, usize)>,
    {
        let mut text = String::new();
        let mut entries = Vec::new();
        for (c, start, end) in scalars {
            debug_assert!(
                entries
                    .last()
                    .is_none_or(|e: &Entry| e.start <= start && e.end <= end),
                "provenance must be non-decreasing"
            );
            entries.push(Entry {
                out: text.len(),
                start,
                end,
            });
            text.push(c);
        }
        let text_len = text.len();
        (text, OffsetMap { entries, text_len })
    }

    /// Index of the output scalar that contains byte `p`, for `p < text_len`.
    fn index_at(&self, p: usize) -> usize {
        // entries[0].out == 0 <= p, so the partition point is at least 1.
        self.entries
            .partition_point(|e| e.out <= p)
            .saturating_sub(1)
    }

    /// Maps one boundary of the normalized text to the original input (C2).
    ///
    /// - `p < text.len()`: the provenance start of the scalar at `p`;
    /// - `p == text.len() > 0`: the provenance end of the last scalar;
    /// - empty text: `0`.
    ///
    /// Outside the contract, `p` inside a scalar maps like that scalar's
    /// start, and `p > text.len()` maps like `text.len()`.
    pub fn to_original(&self, p: usize) -> usize {
        let Some(last) = self.entries.last() else {
            return 0;
        };
        if p >= self.text_len {
            return last.end;
        }
        self.entries
            .get(self.index_at(p))
            .map_or(last.end, |e| e.start)
    }

    /// Maps a range of the normalized text to the original input (C2): the
    /// minimum provenance start through the maximum provenance end of the
    /// output scalars in `r`.
    ///
    /// Outside the contract, an empty or reversed range, or one past the end,
    /// gives the empty range at `to_original(r.start)`.
    pub fn to_original_range(&self, r: Range<usize>) -> Range<usize> {
        if r.start >= r.end || r.start >= self.text_len {
            let x = self.to_original(r.start);
            return x..x;
        }
        let first = self.index_at(r.start);
        let last = self
            .entries
            .partition_point(|e| e.out < r.end)
            .saturating_sub(1);
        let Some(slice) = self.entries.get(first..=last) else {
            let x = self.to_original(r.start);
            return x..x;
        };
        // Provenance starts and ends are non-decreasing (see `from_scalars`),
        // so the first entry has the minimum start and the last the maximum end.
        match (slice.first(), slice.last()) {
            (Some(f), Some(l)) => f.start..l.end,
            _ => {
                let x = self.to_original(r.start);
                x..x
            }
        }
    }
}
