//! Byte offsets to 1-based character positions (C4) in one pass.

/// `span::bytes_to_scalar1` counts from the start each time, which is
/// quadratic over the tokens of a large text. This remembers the last answer
/// and counts only the characters in between.
pub struct Scalars<'a> {
    text: &'a str,
    byte: usize,
    chars: usize,
}

impl<'a> Scalars<'a> {
    pub fn new(text: &'a str) -> Self {
        Scalars {
            text,
            byte: 0,
            chars: 0,
        }
    }

    /// The position of `byte`, which must be a character boundary.
    pub fn at(&mut self, byte: usize) -> i32 {
        let count = |from, to| self.text[from..to].chars().count();
        if byte >= self.byte {
            self.chars += count(self.byte, byte);
        } else {
            // Neighbouring token spans may overlap (CR-9).
            self.chars -= count(byte, self.byte);
        }
        self.byte = byte;
        // PostgreSQL text is under 1 GiB, so this cannot saturate.
        i32::try_from(self.chars + 1).unwrap_or(i32::MAX)
    }
}
