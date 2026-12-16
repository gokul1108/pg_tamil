//! C10 verified tiers and letter alignment.
//!
//! `verify` checks the four verified tiers in order (ExactOriginal,
//! ExactNormalized, Compact, SandhiRule) and returns the first hit. Every
//! match is the leftmost letter-aligned occurrence; unaligned occurrences are
//! skipped. Compact hits are mapped back to the original line through code
//! units, then C3 units, then normalized bytes, then the C2 provenance map.

use core::ops::Range;

use tamil_core::{RulesVersion, UnitKind, letters, normalize};

use crate::compact::{CodeUnit, compact_ascii_indexed};
use crate::plan::{QueryPlan, VariantKind};
use crate::types::{ByteSpan, Evidence, Tier, Verified};

const SRI: &str = "ஸ\u{0BCD}ர\u{0BC0}";
const KSHA: &str = "க\u{0BCD}ஷ";

/// A vowel sign, pulli or U+0BD7: a scalar no aligned occurrence starts or
/// ends before (C10).
fn is_mark(c: char) -> bool {
    matches!(
        c,
        '\u{0BBE}'..='\u{0BC2}' | '\u{0BC6}'..='\u{0BC8}' | '\u{0BCA}'..='\u{0BCD}' | '\u{0BD7}'
    )
}

/// The byte ranges of the `ஸ்ரீ` and `க்ஷ` letters among the C3 `units` of
/// `text`, in order.
fn conjuncts_of(text: &str, units: &[tamil_core::Unit]) -> Vec<Range<usize>> {
    units
        .iter()
        .filter(|u| u.kind == UnitKind::Letter)
        .filter(|u| {
            text.get(u.range.clone())
                .is_some_and(|s| s.starts_with(SRI) || s.starts_with(KSHA))
        })
        .map(|u| u.range.clone())
        .collect()
}

/// The byte ranges of the `ஸ்ரீ` and `க்ஷ` letters (C3) of `text`.
fn conjunct_ranges(text: &str) -> Vec<Range<usize>> {
    conjuncts_of(text, &letters(text).0)
}

/// Every start of `pattern` in `text`, overlapping ones included, in order:
/// one Knuth–Morris–Pratt pass, O(len(text) + len(pattern)). Both are valid
/// UTF-8, so every byte match starts and ends on char boundaries.
fn occurrences<'a>(text: &'a [u8], pattern: &'a [u8]) -> impl Iterator<Item = usize> + 'a {
    // fail[i]: length of the longest proper border of pattern[..=i].
    let mut fail = vec![0usize; pattern.len()];
    let mut k = 0;
    for i in 1..pattern.len() {
        while k > 0 && pattern[i] != pattern[k] {
            k = fail[k - 1];
        }
        if pattern[i] == pattern[k] {
            k += 1;
        }
        fail[i] = k;
    }
    let mut matched = 0;
    text.iter().enumerate().filter_map(move |(i, &byte)| {
        if pattern.is_empty() {
            return None;
        }
        while matched > 0 && byte != pattern[matched] {
            matched = fail[matched - 1];
        }
        if byte == pattern[matched] {
            matched += 1;
        }
        if matched == pattern.len() {
            matched = fail[matched - 1];
            return Some(i + 1 - pattern.len());
        }
        None
    })
}

/// Whether `[a, b)` of `text` is letter-aligned (C10).
fn is_aligned(text: &str, conjuncts: &[Range<usize>], a: usize, b: usize) -> bool {
    let mark_at = |p: usize| {
        text.get(p..)
            .and_then(|s| s.chars().next())
            .is_some_and(is_mark)
    };
    // `conjuncts` is sorted and non-overlapping (C3 units in order), so the
    // only range that can contain p is the last one starting before it.
    let inside = |p: usize| {
        let i = conjuncts.partition_point(|r| r.start < p);
        i > 0 && conjuncts.get(i - 1).is_some_and(|r| p < r.end)
    };
    !mark_at(a) && !mark_at(b) && !inside(a) && !inside(b)
}

/// The leftmost letter-aligned occurrence of `pattern` in `text`, scanning
/// every occurrence (overlapping ones included). An empty pattern never hits.
fn find_aligned(text: &str, conjuncts: &[Range<usize>], pattern: &str) -> Option<Range<usize>> {
    occurrences(text.as_bytes(), pattern.as_bytes())
        .map(|start| start..start + pattern.len())
        .find(|r| is_aligned(text, conjuncts, r.start, r.end))
}

/// The leftmost occurrence of `pattern` in `code` that starts and ends on
/// `CodeUnit` boundaries, as the indices of its first and last code units.
pub(crate) fn find_compact(
    code: &str,
    units: &[CodeUnit],
    pattern: &str,
) -> Option<(usize, usize)> {
    occurrences(code.as_bytes(), pattern.as_bytes()).find_map(|start| {
        let first = units.partition_point(|u| u.code.start < start);
        if units.get(first)?.code.start != start {
            return None;
        }
        let end = start + pattern.len();
        let last = units.partition_point(|u| u.code.end < end);
        (units.get(last)?.code.end == end).then_some((first, last))
    })
}

/// The line, normalized, with what compact matching needs. The compact key
/// is computed only when a compact tier is reached.
struct NormalizedLine {
    normalized: tamil_core::Normalized,
    conjuncts: Vec<Range<usize>>,
    unit_ranges: Vec<Range<usize>>,
    compact: std::cell::OnceCell<(String, Vec<CodeUnit>)>,
}

impl NormalizedLine {
    fn new(original_line: &str, v: RulesVersion) -> Self {
        let normalized = normalize(original_line, v);
        let units = letters(&normalized.text).0;
        let conjuncts = conjuncts_of(&normalized.text, &units);
        let unit_ranges = units.into_iter().map(|u| u.range).collect();
        NormalizedLine {
            normalized,
            conjuncts,
            unit_ranges,
            compact: std::cell::OnceCell::new(),
        }
    }

    /// A compact hit, mapped code units → C3 units → normalized bytes →
    /// original bytes (C2 `to_original_range`).
    fn compact_span(&self, pattern: &str) -> Option<ByteSpan> {
        let (code, code_units) = self
            .compact
            .get_or_init(|| compact_ascii_indexed(&self.normalized.text));
        let (first, last) = find_compact(code, code_units, pattern)?;
        let start = self
            .unit_ranges
            .get(code_units.get(first)?.unit_index)?
            .start;
        let end = self.unit_ranges.get(code_units.get(last)?.unit_index)?.end;
        Some(self.normalized.map.to_original_range(start..end).into())
    }
}

fn verified(tier: Tier, span: ByteSpan, evidence: Evidence) -> Verified {
    Verified {
        tier,
        spans: vec![span],
        evidence: vec![evidence],
    }
}

/// The verified tiers of `plan` against one line (C10).
///
/// Returns `None` unless `plan.tamil_only`, or when no verified tier hits.
/// Spans are bytes into `original_line`. Never panics, for any plan and any
/// line.
pub fn verify(plan: &QueryPlan, original_line: &str) -> Option<Verified> {
    if !plan.tamil_only {
        return None;
    }
    let v = RulesVersion::try_from(plan.rules_version).ok()?;
    let literal = plan.literal.as_deref().unwrap_or("");

    // 1. ExactOriginal.
    let conjuncts = conjunct_ranges(original_line);
    if let Some(r) = find_aligned(original_line, &conjuncts, literal) {
        return Some(verified(
            Tier::ExactOriginal,
            r.into(),
            Evidence::LiteralSubstring,
        ));
    }

    let line = NormalizedLine::new(original_line, v);

    // 2. ExactNormalized.
    if let Some(r) = find_aligned(&line.normalized.text, &line.conjuncts, literal) {
        let span = line.normalized.map.to_original_range(r).into();
        return Some(verified(
            Tier::ExactNormalized,
            span,
            Evidence::LiteralSubstring,
        ));
    }

    // 3. Compact: the Literal compact pattern.
    let literal_hit = plan
        .compact_patterns
        .iter()
        .filter(|p| p.kind == VariantKind::Literal)
        .find_map(|p| line.compact_span(&p.text));
    if let Some(span) = literal_hit {
        return Some(verified(Tier::Compact, span, Evidence::CompactSubstring));
    }

    // 4. SandhiRule: the first Gemination or Elision pattern, in list order.
    plan.compact_patterns.iter().find_map(|p| {
        let evidence = match p.kind {
            VariantKind::Gemination => Evidence::GeminationVariant,
            VariantKind::Elision => Evidence::ElisionVariant,
            VariantKind::Literal | VariantKind::Spelling => return None,
        };
        let span = line.compact_span(&p.text)?;
        Some(verified(Tier::SandhiRule, span, evidence))
    })
}
