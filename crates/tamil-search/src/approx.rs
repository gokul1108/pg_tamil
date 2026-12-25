//! C10 approximate token matching and highlights.
use crate::{
    ByteSpan, Candidate, Evidence, QueryPlan, RulesVersion, Variant, VariantKind, VariantToken,
    roman_key_indexed, roman_skeleton_indexed,
};
use std::ops::Range;
use tamil_core::{letters, normalize, tokenize_normalized};

/// Sellers' substring distance in one column of memory. Each cell keeps
/// (distance, earliest start) so that tied edit paths have a stable origin.
/// A used byte starts a fresh column, forbidding any overlapping interval.
fn find(pattern: &[u8], text: &[u8], used: &[bool], from: usize) -> Option<Range<usize>> {
    let n = pattern.len();
    if n == 0 || n - n / 4 > text.len().saturating_sub(from) {
        return None;
    }
    let mut col: Vec<_> = (0..=n).map(|i| (i, from)).collect();
    let mut best = None;
    for (pos, &byte) in text.iter().enumerate().skip(from) {
        let end = pos + 1;
        if used[pos] {
            for (i, cell) in col.iter_mut().enumerate() {
                *cell = (i, end);
            }
            continue;
        }
        let mut diagonal = col[0];
        col[0] = (0, end);
        for (i, &p) in pattern.iter().enumerate() {
            let above = col[i];
            let left = col[i + 1];
            col[i + 1] = (diagonal.0 + usize::from(byte != p), diagonal.1)
                .min((above.0 + 1, above.1))
                .min((left.0 + 1, left.1));
            diagonal = left;
        }
        let (edits, start) = col[n];
        if edits == 0 {
            return Some(start..end);
        }
        if edits <= n / 4 {
            let hit = (edits, start, end);
            best = Some(best.map_or(hit, |prev| hit.min(prev)));
        }
    }
    best.map(|(_, a, b)| a..b)
}

/// One adjacent swap, only when the other term supplies exact evidence.
/// Avoid expanding SQL variants or relaxing the edit budget for every token.
fn swapped(pattern: &[u8], text: &[u8], used: &[bool]) -> Option<Range<usize>> {
    if !(4..=32).contains(&pattern.len()) {
        return None;
    }
    let start = text
        .windows(pattern.len())
        .enumerate()
        .find_map(|(i, window)| {
            let j = window.iter().zip(pattern).position(|(a, b)| a != b)?;
            (j + 1 < pattern.len()
                && window[j] == pattern[j + 1]
                && window[j + 1] == pattern[j]
                && window[j + 2..] == pattern[j + 2..]
                && !used[i..i + pattern.len()].contains(&true))
            .then_some(i)
        })?;
    Some(start..start + pattern.len())
}

// Swap before folding so that a broken digraph or vowel pair can be repaired.
fn repaired_swap(raw: &str, mut matches: impl FnMut(&str) -> bool) -> bool {
    if !raw.is_ascii() || !(4..=24).contains(&raw.len()) {
        return false;
    }
    let mut bytes = raw.as_bytes().to_vec();
    (1..bytes.len()).any(|i| {
        if bytes[i - 1] == bytes[i] {
            return false;
        }
        bytes.swap(i - 1, i);
        let yes = std::str::from_utf8(&bytes).is_ok_and(|s| matches(&crate::roman_skeleton(s)));
        bytes.swap(i - 1, i);
        yes
    })
}

/// Check the repaired Latin prefix against the original first word and
/// its continuation. This can recover a split digraph or a vowel pair.
fn repaired_prefix(variant: &Variant, candidate: &Candidate) -> Option<(Range<usize>, u16)> {
    let (token, tail) = match variant.tokens.as_slice() {
        [first] => (first, ""),
        [first, second] if second.compact.is_none() && second.skeleton.len() >= 3 => {
            (first, second.skeleton.as_str())
        }
        _ => return None,
    };
    if variant.cost != 0 || token.compact.is_some() || variant.text.len() < 7 {
        return None;
    }
    let mut words = candidate.keys.roman_key.split_whitespace();
    let (left, right) = (words.next()?, words.next()?);
    let first = crate::roman_skeleton(left);
    if first.len() < 3 || first.len() > token.text.len() {
        return None;
    }
    let source = &candidate.keys.roman_skeleton;
    let mut end = None;
    let mut score = 6899;
    if source.starts_with(&variant.text) {
        return None;
    }
    repaired_swap(&token.text, |key| {
        if key == token.skeleton {
            return false;
        }
        if !tail.is_empty() {
            if key.len() + tail.len() >= 7
                && key == first
                && source
                    .strip_prefix(key)
                    .is_some_and(|rest| rest.starts_with(tail))
            {
                end = Some(key.len() + tail.len());
            }
        } else if key.len() >= 9
            && key.len() == first.len() + 1
            && source.starts_with(key)
            && key.starts_with(&first)
            && crate::roman_skeleton(right).starts_with(&key[key.len() - 2..])
        {
            // C7 can merge the first word's last consonant with the
            // second word's first. Only one new character corroborates
            // the repair, so keep this below strong ordinary matches.
            score = 6399;
            end = Some(key.len());
        } else if key.len() >= 7 && key.len() >= first.len() + 2 && key.starts_with(&first) {
            if source.starts_with(key) {
                end = Some(key.len());
            } else if key.len() >= 10 && source.starts_with(&key[..key.len() - 1]) {
                // The last fold can change when typing stops inside a word.
                end = right.char_indices().skip(1).take(24).find_map(|(i, _)| {
                    (crate::roman_skeleton(&format!("{left} {}", &right[..i])) == key)
                        .then_some(key.len() - 1)
                });
            }
        }
        end.is_some()
    });
    end.map(|len| (0..len, score))
}

/// A reader may stop before the final vowel sign in the Tamil word and
/// before the final vowel in the Latin word. Require both source words.
fn mixed_prefix(variant: &Variant, candidate: &Candidate) -> Option<Range<usize>> {
    let [a, b] = variant.tokens.as_slice() else {
        return None;
    };
    if a.compact.is_none()
        || b.compact.is_some()
        || a.text.chars().count() < 4
        || (b.skeleton.len() < 4
            && !(b.skeleton.len() == 3 && a.text.chars().count() >= 6 && b.text.len() >= 6))
    {
        return None;
    }
    let first = candidate.keys.normalized.split_whitespace().next()?;
    let suffix = first.strip_prefix(&a.text)?;
    if suffix.chars().count() > 1
        || !suffix
            .chars()
            .all(|c| matches!(c, 'ா'..='ூ' | 'ெ'..='ை' | 'ொ'..='்'))
    {
        return None;
    }
    let mut words = candidate.keys.roman_key.split_whitespace();
    let (left, right) = (words.next()?, words.next()?);
    let stem = b.skeleton.strip_suffix('a').unwrap_or(&b.skeleton);
    let doubled = b.text.ends_with('e')
        && right.ends_with("ee")
        && crate::roman_skeleton(&format!("{}e", b.text)) == crate::roman_skeleton(right);
    if stem.len() < 3 || !(crate::roman_skeleton(right).starts_with(stem) || doubled) {
        return None;
    }
    Some(0..crate::roman_skeleton(&format!("{left} {right}")).len())
}

/// The stored skeleton folds across spaces, so an ending consonant can
/// also be the next term's initial. Verify the original two words before
/// folding. This also handles a swap that broke a digraph (e.g. "th").
fn word_pair(variant: &Variant, roman: &str) -> Option<Range<usize>> {
    let [a, b] = variant.tokens.as_slice() else {
        return None;
    };
    if a.compact.is_some() || b.compact.is_some() || a.skeleton.len() < 4 || b.skeleton.len() < 3 {
        return None;
    }
    let mut words = roman.split_whitespace();
    let (left, right) = (words.next()?, words.next()?);
    let sa = crate::roman_skeleton(left);
    let sb = crate::roman_skeleton(right);
    let repair = |raw: &str, sk: &str, expected: &str, source: &str| {
        if !raw.is_ascii() || !sk.is_ascii() || !(4..=24).contains(&raw.len()) {
            return false;
        }
        // Some readers use ny for word-initial ஞ. Only consider that
        // convention if the actual source has nj at the same position.
        let alt;
        let sk = if raw.starts_with("ny") && source.starts_with("nj") {
            alt = crate::roman_skeleton(&raw.replacen("ny", "nj", 1));
            alt.as_str()
        } else {
            sk
        };
        // A single dropped letter with a matching neighbouring word.
        if expected.is_ascii() && sk.len() >= 4 && sk.len() + 1 == expected.len() {
            let skip = sk
                .bytes()
                .zip(expected.bytes())
                .take_while(|(a, b)| a == b)
                .count();
            if sk[skip..] == expected[skip + 1..] {
                return true;
            }
        }
        // Dropping the consonant between two identical vowels collapses
        // the vowel pair as well (e.g. "pala" -> "paa" -> "pa").
        if sk.len() + 2 == expected.len() && expected.is_ascii() {
            let bytes = expected.as_bytes();
            if (1..bytes.len() - 1).any(|i| {
                b"aeiou".contains(&bytes[i - 1])
                    && bytes[i - 1] == bytes[i + 1]
                    && !b"aeiou".contains(&bytes[i])
                    && sk[..i] == expected[..i]
                    && sk[i..] == expected[i + 2..]
            }) {
                return true;
            }
        }
        if sk.len() == expected.len()
            && swapped(
                sk.as_bytes(),
                expected.as_bytes(),
                &vec![false; expected.len()],
            )
            .is_some()
        {
            return true;
        }
        // Deleting a consonant can form a new vowel digraph (e.g. ei).
        // Re-fold after the deletion instead of editing a folded key.
        if sk.len() >= 5
            && source.is_ascii()
            && source.len() <= 24
            && (0..source.len()).any(|i| {
                let mut missing = source.to_owned();
                missing.remove(i);
                crate::roman_skeleton(&missing) == sk
            })
        {
            return true;
        }
        repaired_swap(raw, |s| s == expected)
    };
    if (b.skeleton == sb && (a.skeleton == sa || repair(&a.text, &a.skeleton, &sa, left)))
        || (a.skeleton == sa && repair(&b.text, &b.skeleton, &sb, right))
    {
        return Some(0..crate::roman_skeleton(&format!("{left} {right}")).len());
    }
    None
}

/// Whole-word Levenshtein distance, stopping beyond the remaining budget.
/// Skip equal runs iteratively so recursion depth is bounded by three edits.
fn word_edits(a: &[u8], b: &[u8], budget: usize) -> usize {
    if a.len().abs_diff(b.len()) > budget {
        return budget + 1;
    }
    let common = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let (a, b) = (&a[common..], &b[common..]);
    if a.is_empty() || b.is_empty() {
        return a.len() + b.len();
    }
    if budget == 0 {
        return 1;
    }
    1 + word_edits(&a[1..], &b[1..], budget - 1)
        .min(word_edits(&a[1..], b, budget - 1))
        .min(word_edits(a, &b[1..], budget - 1))
}

/// Folding across spaces can merge sounds from two words. Check each
/// source word independently when a long Latin query covers the whole line.
fn verifies_latin_line(variant: &Variant, roman: &str) -> bool {
    if variant.tokens.len() < 3 || variant.text.len() < 12 {
        return false;
    }
    let mut words = roman.split_whitespace();
    let mut anchors = 0;
    let mut budget = 3;
    for (i, token) in variant.tokens.iter().enumerate() {
        let Some(word) = words.next() else {
            return false;
        };
        if token.compact.is_some() || token.skeleton.is_empty() {
            return false;
        }
        let source = crate::roman_skeleton(word);
        let alternative;
        let query = if word.starts_with("nj") && token.text.starts_with("ny") {
            alternative = crate::roman_skeleton(&token.text.replacen("ny", "nj", 1));
            &alternative
        } else {
            &token.skeleton
        };
        // A final nj followed by s folds to a shared s. Require both
        // the source and the next query word to confirm the boundary.
        let shared = word.ends_with("nj")
            && source.strip_suffix('s') == Some(query)
            && words.clone().next().is_some_and(|w| w.starts_with('s'))
            && variant
                .tokens
                .get(i + 1)
                .is_some_and(|t| t.skeleton.starts_with('s'));
        if query == &source || shared {
            anchors += usize::from(query.len() >= 3);
            continue;
        }
        let longer = source.len().max(query.len());
        let edits = word_edits(query.as_bytes(), source.as_bytes(), budget);
        // Retain at least two characters and half of the longer word.
        if edits > budget || longer < edits + 2 || edits * 2 > longer {
            return false;
        }
        budget -= edits;
    }
    words.next().is_none() && anchors >= 2
}

// Unassigned Tamil block scalars occasionally split one source word in
// the Roman key. Rejoin only that internal gap, never real word boundaries.
fn joined_source_words(candidate: &Candidate) -> Option<String> {
    let src = &candidate.keys.normalized;
    let roman = &candidate.keys.roman_key;
    if src.split_whitespace().count() + 1 == roman.split_whitespace().count()
        && let Some((i, word)) = src.split_whitespace().enumerate().find(|(_, w)| {
            let (units, _) = letters(w);
            units.windows(3).any(|u| {
                u[0].script == crate::Script::Tamil
                    && u[2].script == crate::Script::Tamil
                    && u[1].script == crate::Script::Other
                    && w[u[1].range.clone()].starts_with(|c| ('\u{b80}'..='\u{bff}').contains(&c))
            })
        })
    {
        let mut parts: Vec<_> = roman.split_whitespace().collect();
        if i + 1 < parts.len() && crate::roman_key(word) == parts[i..=i + 1].join(" ") {
            let joined = parts[i..=i + 1].concat();
            parts.splice(i..=i + 1, [joined.as_str()]);
            return Some(parts.join(" "));
        }
    }
    None
}

// A single consonant change can obscure a word boundary in the folded
// key. Compare the original Tamil words and keep every vowel sign intact.
fn tamil_pair(variant: &Variant, candidate: &Candidate) -> Option<Range<usize>> {
    let [a, b] = variant.tokens.as_slice() else {
        return None;
    };
    if variant.cost != 0 || a.compact.is_none() || b.compact.is_none() {
        return None;
    }
    let mut words = candidate.keys.normalized.split_whitespace();
    let (first, second) = (words.next()?, words.next()?);
    if b.text != second
        || letters(second).0.len() < 4
        || letters(first).0.len() < 4
        || first.chars().count() != a.text.chars().count()
    {
        return None;
    }
    let mut diff = first.chars().zip(a.text.chars()).filter(|(a, b)| a != b);
    let (left, right) = diff.next()?;
    let consonants = "கஙசஞடணதநபமயரலவழளறனஜஷஸஹ";
    if !consonants.contains(left) || !consonants.contains(right) || diff.next().is_some() {
        return None;
    }
    Some(0..crate::roman_skeleton(&crate::roman_key(&format!("{first} {second}"))).len())
}

/// Expand skeleton hits to the original C4 tokens. C7 may assign one
/// character to units on both sides of a token boundary (CR-8).
fn highlights(line: &str, hits: &[Range<usize>], version: RulesVersion) -> Vec<ByteSpan> {
    let normalized = normalize(line, version);
    let (roman, units) = roman_key_indexed(&normalized.text);
    let (_, provenance) = roman_skeleton_indexed(&roman, &units);
    let (letters, _) = letters(&normalized.text);
    let mut touched = vec![false; letters.len()];
    for hit in hits {
        // C10 takes one enclosing interval per match. A token between
        // matches is distinct from one absorbed inside a single match.
        let units = provenance
            .get(hit.clone())
            .unwrap_or_default()
            .iter()
            .filter(|range| !range.is_empty())
            .cloned()
            .reduce(|a, b| a.start.min(b.start)..a.end.max(b.end));
        if let Some(slice) = units.and_then(|range| touched.get_mut(range)) {
            slice.fill(true);
        }
    }
    let mut spans: Vec<ByteSpan> = Vec::new();
    let mut cursor = 0;
    for (token, bytes) in tokenize_normalized(&normalized) {
        let mut matched = false;
        while cursor < letters.len() && letters[cursor].range.start < bytes.end {
            matched |= touched[cursor] && letters[cursor].range.end > bytes.start;
            cursor += 1;
        }
        if !matched {
            continue;
        }
        if let Some(last) = spans.last_mut()
            && (last.end >= token.start
                || line
                    .get(last.end..token.start)
                    .is_some_and(|s| s.trim().is_empty()))
        {
            last.end = last.end.max(token.end);
        } else {
            spans.push((token.start..token.end).into());
        }
    }
    spans
}

/// Query words matched on one side of a crossing.
#[derive(Clone, Copy, Default)]
struct Side {
    /// Weight of all words, of the matched ones, and the matched weight
    /// after charging inexact words a quarter.
    total: u64,
    matched: u64,
    strength: u64,
    words: usize,
    /// Some exact word is long enough and not found all over the edition.
    anchored: bool,
}

impl Side {
    fn stands_alone(self) -> bool {
        self.words >= 2 && self.anchored && self.matched * 10_000 >= self.total * 6000
    }
}

/// The literal words of a Latin query, for the C10 approximate crossing.
pub(crate) struct Words(Vec<Word>);

struct Word {
    skeleton: Vec<u8>,
    reversed: Vec<u8>,
    weight: u64,
    ubiquitous: bool,
}

impl Word {
    /// An inexact word counts three quarters.
    fn strength(&self, exact: bool) -> u64 {
        if exact {
            self.weight
        } else {
            self.weight * 3 / 4
        }
    }
}

/// One line as the first and as the second line of a crossing. Entry `k` of
/// `before` covers the first `k` words, matched forwards from the start of
/// the line. Entry `k` of `after` covers the last `k`, matched backwards from
/// its end. Both are computed once, whatever the number of splits.
pub(crate) struct Sides {
    before: Vec<Side>,
    after: Vec<Side>,
}

impl Words {
    pub(crate) fn of(plan: &QueryPlan) -> Option<Self> {
        let literal = plan
            .skeleton_variants
            .first()
            .filter(|v| v.kind == VariantKind::Literal)?;
        // A supplied plan can hold any text, and lengths here are in bytes.
        let latin = |t: &VariantToken| t.compact.is_none() && t.skeleton.is_ascii();
        if !plan.fuzzy_enabled || !literal.tokens.iter().all(latin) {
            return None;
        }
        let words = literal.tokens.iter().filter(|t| !t.skeleton.is_empty());
        let words = words
            .map(|t| {
                let fragments = plan.fragments.get(t.source_tokens.clone())?;
                Some(Word {
                    skeleton: t.skeleton.clone().into_bytes(),
                    reversed: t.skeleton.bytes().rev().collect(),
                    weight: fragments.iter().map(|f| u64::from(f.idf_bp)).max()?,
                    ubiquitous: fragments.iter().all(|f| f.ubiquitous),
                })
            })
            .collect::<Option<Vec<_>>>()?;
        (words.len() >= 4).then_some(Self(words))
    }

    pub(crate) fn sides(&self, skeleton: &str, poll: &mut dyn FnMut()) -> Sides {
        let text = skeleton.as_bytes();
        let reversed: Vec<u8> = text.iter().rev().copied().collect();
        let unused = vec![false; text.len()];
        let mut follow = |words: &mut dyn Iterator<Item = (&Word, &Vec<u8>)>, text: &[u8]| {
            let mut cursor = 0;
            let mut sides = vec![Side::default()];
            let mut side = Side::default();
            for (word, pattern) in words {
                poll();
                side.total += word.weight;
                if let Some(hit) = find(pattern, text, &unused, cursor) {
                    let exact = text[hit.clone()] == **pattern;
                    side.matched += word.weight;
                    side.strength += word.strength(exact);
                    side.words += usize::from(pattern.len() >= 3);
                    side.anchored |=
                        exact && pattern.len() >= 4 && word.weight > 0 && !word.ubiquitous;
                    cursor = hit.end;
                }
                sides.push(side);
            }
            sides
        };
        Sides {
            before: follow(&mut self.0.iter().map(|w| (w, &w.skeleton)), text),
            after: follow(
                &mut self.0.iter().rev().map(|w| (w, &w.reversed)),
                &reversed,
            ),
        }
    }

    /// The score of the best split of the query between line `a` and the next
    /// line `b`. Each line needs evidence of its own.
    pub(crate) fn crossing(&self, a: &Sides, b: &Sides) -> Option<u16> {
        let n = self.0.len();
        (2..=n - 2)
            .map(|k| (a.before[k], b.after[n - k]))
            .filter(|(left, right)| left.stands_alone() && right.stands_alone())
            .filter_map(|(left, right)| self.score(left.strength + right.strength))
            .max()
    }

    /// The score if this one line had to answer the whole query, with each
    /// word looked up anywhere in it.
    pub(crate) fn alone(&self, skeleton: &str, poll: &mut dyn FnMut()) -> Option<u16> {
        let text = skeleton.as_bytes();
        let unused = vec![false; text.len()];
        let matched = self.0.iter().filter_map(|word| {
            poll();
            let hit = find(&word.skeleton, text, &unused, 0)?;
            Some(word.strength(text[hit] == *word.skeleton))
        });
        self.score(matched.sum())
    }

    fn score(&self, strength: u64) -> Option<u16> {
        let total: u64 = self.0.iter().map(|w| w.weight).sum();
        let strength = (strength * 10_000).checked_div(total)?;
        (strength >= 7000).then_some(())?;
        u16::try_from(5000 + strength * 999 / 10_000).ok()
    }
}

pub(crate) struct Approx<'a> {
    pub score: u16,
    pub spans: Vec<ByteSpan>,
    pub evidence: Vec<Evidence>,
    /// The variant whose cost is in `score`. A repair can win with another
    /// variant than the one that retrieved the line.
    pub variant: &'a Variant,
    /// The trigram distance in `score`. A repair is not charged for it.
    pub distance: Option<u16>,
}

pub(crate) fn score<'a>(
    plan: &'a QueryPlan,
    candidate: &Candidate,
    variant: &'a Variant,
) -> Option<Approx<'a>> {
    let version = RulesVersion::try_from(plan.rules_version).ok()?;
    let distance = candidate.skeleton_distance_bp?;
    let text = candidate.keys.roman_skeleton.as_bytes();
    let mut used = vec![false; text.len()];
    let mut hits = Vec::new();
    let mut cursor = 0;
    let mut previous_end = None;
    let (mut n, mut pairs, mut total, mut covered) = (0u64, 0u64, 0u64, 0u64);
    let mut ubiquitous = true;
    let mut rare = false;
    let mut exact_tokens = 0;
    let mut short_tamil_edit = false;
    let mut missing = None;
    for token in variant.tokens.iter().filter(|t| !t.skeleton.is_empty()) {
        let fragments = plan.fragments.get(token.source_tokens.clone())?;
        let weight = fragments.iter().map(|f| u64::from(f.idf_bp)).max()?;
        total += weight;
        n += 1;
        let pattern = token.skeleton.as_bytes();
        let found = find(pattern, text, &used, cursor).or_else(|| {
            if cursor > 0 {
                find(pattern, text, &used, 0)
            } else {
                None
            }
        });
        if let Some(hit) = found {
            if &text[hit.clone()] == pattern {
                exact_tokens += 1;
            } else if plan.tamil_only
                && pattern.len() <= 4
                && !token
                    .compact
                    .as_ref()
                    .is_some_and(|key| candidate.keys.compact_ascii.contains(key))
            {
                short_tamil_edit = true;
            }
            covered += weight;
            ubiquitous &= fragments.iter().all(|f| f.ubiquitous);
            rare |= weight >= 9000;
            if previous_end.is_some_and(|end| end <= hit.start) {
                pairs += 1;
            }
            used[hit.clone()].fill(true);
            cursor = hit.end;
            previous_end = Some(hit.end);
            hits.push(hit);
        } else {
            missing = Some((n, token));
            previous_end = None;
        }
    }
    // Finish ordinary matching first so a speculative swap can never
    // take a span away from the other token's exact match.
    if variant.tokens.len() == 2
        && n == 2
        && exact_tokens == 1
        && let Some((index, token)) = missing
        && token.compact.is_none()
        && let Some(hit) = swapped(token.skeleton.as_bytes(), text, &used)
    {
        hits.insert(index as usize - 1, hit);
        pairs = u64::from(hits[0].end <= hits[1].start);
        covered = total;
        ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
        rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
    }
    // A verified prefix has its own evidence and cost. The KNN variant's
    // distance belongs only to the ordinary match, never to a different repair.
    let complete = exact_tokens == n && pairs + 1 == n;
    let mut prefix = if !complete && (1..=2).contains(&n) && distance > 0 && !plan.tamil_only {
        plan.skeleton_variants
            .iter()
            .filter(|v| v.tokens.len() == n as usize)
            .find_map(|v| {
                repaired_prefix(v, candidate)
                    .or_else(|| {
                        mixed_prefix(v, candidate)
                            .map(|span| (span, 6899u16.saturating_sub(v.cost / 3)))
                    })
                    .map(|(span, score)| (span, score, v))
            })
    } else {
        None
    };
    // Folding the whole string can collapse repeated sounds at word
    // boundaries. Only use the combined alignment with a strong trigram
    // match, and highlight the interval we actually verified.
    if n == 2 && (pairs == 0 || exact_tokens == 0) {
        let pair = if plan.tamil_only && distance <= 3500 {
            tamil_pair(variant, candidate)
        } else {
            word_pair(variant, &candidate.keys.roman_key)
        };
        if pair.is_some() {
            exact_tokens = 1;
        }
        let combined = pair.or_else(|| {
            if (plan.tamil_only && distance > 2000)
                || hits.len() >= 2
                || distance > 3500
                || variant.text.len() < 8
                || variant.tokens.iter().any(|t| t.skeleton.len() < 3)
            {
                return None;
            }
            let hit = find(variant.text.as_bytes(), text, &vec![false; text.len()], 0)?;
            // A strong trigram distance can come entirely from the first
            // token. Require distinct, ordered evidence for both terms.
            let [left, right] = variant.tokens.as_slice() else {
                return None;
            };
            let (a, b) = (left.skeleton.as_bytes(), right.skeleton.as_bytes());
            if hit.len() <= a.len().max(b.len()) || hit.len() < 6 {
                return None;
            }
            // Estimate the token boundary in the folded span proportionally.
            // The second term may not borrow a trigram from the first one.
            let split = ((hit.len() * a.len() + (a.len() + b.len()) / 2) / (a.len() + b.len()))
                .clamp(3, hit.len() - 3);
            let (x, y) = text[hit.clone()].split_at(split);
            let anchored =
                |part: &[u8], term: &[u8]| part.windows(3).any(|w| term.windows(3).any(|v| v == w));
            if !anchored(x, a) || !anchored(y, b) {
                return None;
            }
            Some(hit)
        });
        if let Some(hit) = combined {
            hits = vec![hit];
            covered = total;
            pairs = 1;
            ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
            rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
        }
    }
    if n >= 3 && !plan.tamil_only && distance <= 3500 && pairs + 1 < n {
        let verifies = |v: &Variant| {
            verifies_latin_line(v, &candidate.keys.roman_key)
                || joined_source_words(candidate)
                    .is_some_and(|words| verifies_latin_line(v, &words))
        };
        if verifies(variant) {
            hits.clear();
            hits.push(0..text.len());
            covered = total;
            pairs = n - 1;
            ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
            rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
        } else if variant.cost > 0
            && let Some(literal) = plan.skeleton_variants.first()
            && literal.cost == 0
            && verifies(literal)
        {
            // Independent literal evidence, without the selected spelling's distance.
            prefix = Some((0..text.len(), 6000, literal));
        }
    }
    if hits.is_empty() && prefix.is_none() {
        return None;
    }
    let cov = (covered * 10_000).checked_div(total).unwrap_or(0);
    let mut ord = if n == 1 {
        10_000
    } else {
        pairs * 10_000 / (n - 1)
    };
    let sim = 10_000u64.saturating_sub(u64::from(distance));
    let cost = (u64::from(variant.cost) * 10).min(10_000);
    let raw = (4500 * cov + 2000 * ord + 2500 * sim + 1000 * (10_000 - cost)) / 10_000;
    let mut score = u16::try_from(raw * 6999 / 10_000).ok()?;
    // Prefer an exact opening prefix for partial Latin input, without
    // elevating rejected matches or outranking a verified match.
    if !plan.tamil_only
        && candidate.line_no == 1
        && n <= 2
        && (variant.cost == 0 || n == 1)
        && plan.original.trim().chars().count() >= 7
        && score >= plan.accept_threshold
        && (text.starts_with(variant.text.as_bytes())
            || (n == 1
                && variant.cost == 0
                && variant.text.len() >= 6
                && variant.text.strip_suffix('r').is_some_and(|stem| {
                    candidate
                        .keys
                        .roman_skeleton
                        .strip_prefix(stem)
                        .is_some_and(|tail| tail.starts_with("tr"))
                })
                && candidate
                    .keys
                    .normalized
                    .split_whitespace()
                    .next()
                    .is_some_and(|word| word.contains("ற்ற"))))
    {
        // A prefix ending inside ற்ற can be typed as the first r of rr.
        let ceiling = if !text.starts_with(variant.text.as_bytes()) {
            6799
        } else if variant.text.len() <= 5
            && !candidate
                .keys
                .roman_key
                .starts_with(&plan.original.trim().to_ascii_lowercase())
        {
            6899
        } else {
            6999
        };
        score = score
            .saturating_add(450 - variant.cost.min(300) / 3)
            .min(ceiling.max(score));
    }
    // Avoid accepting two unrelated approximate fragments. Tamil input
    // has an additional lossless representation to corroborate the match.
    let weak = if plan.tamil_only && distance > 0 {
        !plan.fragments.iter().any(|f| {
            f.compact
                .as_ref()
                .is_some_and(|c| c.len() >= 3 && candidate.keys.compact_ascii.contains(c))
        }) && !candidate.keys.roman_skeleton.contains(&variant.text)
            && !(exact_tokens > 0
                && variant.tokens.iter().any(|t| {
                    !t.skeleton.is_empty() && candidate.keys.roman_skeleton.starts_with(&t.skeleton)
                }))
    } else {
        n >= 2 && exact_tokens == 0 && distance > 5500
    };
    let uncertain_tamil = plan.tamil_only
        && n >= 2
        && distance > 4500
        && exact_tokens < n
        && !variant
            .tokens
            .iter()
            .any(|t| !t.skeleton.is_empty() && text.starts_with(t.skeleton.as_bytes()));
    if weak || uncertain_tamil || (short_tamil_edit && distance > 3000 && n >= 2) {
        score = score.min(plan.accept_threshold.saturating_sub(1));
    }
    let mut charged = (variant, Some(distance));
    if let Some((span, recovered, repaired)) = prefix
        && (hits.is_empty() || recovered > score)
    {
        charged = (repaired, None);
        hits = vec![span];
        score = recovered;
        ord = 10_000;
        ubiquitous = plan.fragments.iter().all(|f| f.ubiquitous);
        rare = plan.fragments.iter().any(|f| f.idf_bp >= 9000);
    }
    if ubiquitous || total == 0 {
        score = score.min(plan.accept_threshold.saturating_sub(1));
    }
    let mut evidence = Vec::new();
    if n >= 2 && ord == 10_000 {
        evidence.push(Evidence::OrderedTerms);
    }
    evidence.extend([Evidence::RomanSkeleton, Evidence::TokenCoverage]);
    if plan.stats_song_count >= crate::stats::MIN_COMMON_SONGS && rare {
        evidence.push(Evidence::RareTerm);
    }
    Some(Approx {
        score,
        evidence,
        spans: highlights(&candidate.original_text, &hits, version),
        variant: charged.0,
        distance: charged.1,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn line_repair_requires_two_anchors_and_independent_words() {
        let check = |q, s| {
            let p = crate::plan_query(q, RulesVersion::V1, &crate::TermStats::empty()).unwrap();
            verifies_latin_line(&p.skeleton_variants[0], s)
        };
        assert!(check("malar vle kumaran", "malar vele kumaran"));
        assert!(!check("an saravana vle", "anj saravana vele"));
        assert!(!check("malar pul kumaran", "malar vele kumaran"));
        assert!(!check("malar vle kumaran", "malar vele kumaran end"));
        assert!(!check("malar vle kumaran", "malar vele kumaral"));
        assert!(!check("malar vle kumaran", "malarv ele kumaran"));
        assert!(!check("மலர் vle kumaran", "malar vele kumaran"));
    }

    #[test]
    fn chooses_least_distance_then_start_then_end() {
        assert_eq!(find(b"abcd", b"abxdabcdabcd", &[false; 12], 0), Some(4..8));
        // Both "abc" and "abcz" cost 1. The shorter end wins.
        assert_eq!(find(b"abcd", b"abcz", &[false; 4], 0), Some(0..3));
        assert_eq!(
            find(
                b"abcd",
                b"abcdabxd",
                &[false, false, true, false, false, false, false, false],
                0
            ),
            Some(4..8)
        );
    }

    // Independent Levenshtein recurrence with a small edit budget. Try
    // every nonempty interval to check cursor, overlap and tie behaviour.
    fn distance(a: &[u8], b: &[u8], budget: usize) -> usize {
        if a.is_empty() || b.is_empty() {
            return a.len() + b.len();
        }
        if a[0] == b[0] {
            return distance(&a[1..], &b[1..], budget);
        }
        if budget == 0 {
            return 1;
        }
        1 + distance(&a[1..], b, budget - 1)
            .min(distance(a, &b[1..], budget - 1))
            .min(distance(&a[1..], &b[1..], budget - 1))
    }

    proptest::proptest! {
        #[test]
        fn matches_exhaustive_search(pattern in "[akp]{1,10}", line in "[akp]{1,16}",
                                     mask in proptest::num::u16::ANY, from in 0usize..16) {
            let used: Vec<_> = (0..line.len()).map(|i| mask & (1 << i) != 0).collect();
            let budget = pattern.len()/4;
            let limit = budget.min(3);
            proptest::prop_assert_eq!(
                word_edits(pattern.as_bytes(), line.as_bytes(), limit).min(limit+1),
                distance(pattern.as_bytes(), line.as_bytes(), limit).min(limit+1));

            let mut expected = None;
            for start in from..line.len() {
                for end in start+1..=line.len() {
                    if used[end-1] {break;}
                    let d = distance(pattern.as_bytes(), &line.as_bytes()[start..end], budget);
                    let hit = (d,start,end);
                    if d <= budget && expected.is_none_or(|prev| hit < prev) {expected=Some(hit);}
                }
            }
            proptest::prop_assert_eq!(find(pattern.as_bytes(),line.as_bytes(),&used,from),
                expected.map(|(_,a,b)|a..b));
        }
    }
}

#[cfg(test)]
mod swap_tests {
    use super::*;

    #[test]
    fn only_one_adjacent_swap_in_an_unused_interval() {
        let mut used = [false; 8];
        assert_eq!(swapped(b"maru", b"xxmrauxx", &used), Some(2..6));
        used[3] = true;
        assert_eq!(swapped(b"maru", b"xxmrauxx", &used), None);
        assert_eq!(swapped(b"maru", b"muraxxxx", &[false; 8]), None);
        assert_eq!(swapped(b"maru", b"amurxxxx", &[false; 8]), None);
    }
}
