//! Byte offsets to 1-based character positions (C4).

/// The positions of a known set of byte offsets, found in one pass over the
/// text. `span::bytes_to_scalar1` counts from the start for every offset,
/// which is quadratic over the tokens of a large text.
pub struct Positions(Vec<(usize, i32)>);

impl Positions {
    /// `offsets` may be in any order and repeat, because the spans of
    /// neighbouring tokens may overlap (CR-9). Each must be a character
    /// boundary of `text`.
    pub fn new(text: &str, offsets: impl IntoIterator<Item = usize>) -> Self {
        let mut offsets: Vec<usize> = offsets.into_iter().collect();
        offsets.sort_unstable();
        offsets.dedup();
        let (mut byte, mut position) = (0, 1_usize);
        Positions(
            offsets
                .into_iter()
                .map(|to| {
                    position += text[byte..to].chars().count();
                    byte = to;
                    // PostgreSQL text is under 1 GiB, so this always fits.
                    (to, i32::try_from(position).unwrap_or(i32::MAX))
                })
                .collect(),
        )
    }

    /// The position of an offset given to [`Positions::new`].
    pub fn at(&self, byte: usize) -> i32 {
        self.0
            .binary_search_by_key(&byte, |&(b, _)| b)
            .map_or(i32::MAX, |i| self.0[i].1)
    }
}
