//! The C5 Tamil scalar inventory, shared by normalization (C2) and letter
//! segmentation (C3) so the two cannot drift apart.

/// Pulli (virama), U+0BCD.
pub(crate) const PULLI: char = '\u{0BCD}'; // ்
/// Aytham, U+0B83.
pub(crate) const AYTHAM: char = '\u{0B83}'; // ஃ

/// The 22 consonants of C5: the 18 Tamil consonants and ஜ ஷ ஸ ஹ.
/// C2 has already folded ஶ to ஸ, so ஶ is not in the inventory.
pub(crate) fn is_consonant(c: char) -> bool {
    matches!(
        c,
        'க' | 'ங'
            | 'ச'
            | 'ஞ'
            | 'ட'
            | 'ண'
            | 'த'
            | 'ந'
            | 'ப'
            | 'ம'
            | 'ய'
            | 'ர'
            | 'ல'
            | 'வ'
            | 'ழ'
            | 'ள'
            | 'ற'
            | 'ன'
            | 'ஜ'
            | 'ஷ'
            | 'ஸ'
            | 'ஹ'
    )
}

/// The 11 vowel signs of C5.
pub(crate) fn is_vowel_sign(c: char) -> bool {
    matches!(c, '\u{0BBE}'..='\u{0BC2}' | '\u{0BC6}'..='\u{0BC8}' | '\u{0BCA}'..='\u{0BCC}')
}

/// The 12 independent vowels of C5.
pub(crate) fn is_independent_vowel(c: char) -> bool {
    matches!(c, '\u{0B85}'..='\u{0B8A}' | '\u{0B8E}'..='\u{0B90}' | '\u{0B92}'..='\u{0B94}')
}

/// A vowel sign or pulli: the marks a consonant may carry.
pub(crate) fn is_sign_or_pulli(c: char) -> bool {
    is_vowel_sign(c) || c == PULLI
}
