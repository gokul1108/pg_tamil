//! C10 line and song ranking. Scores are integer basis points.
use crate::{
    AliasMatch, Branch, Candidate, Evidence, MatchKind, QueryPlan, RankStatus, RankedLine,
    RankedSong, Ranking, Tier, Variant, Verified, align::find_compact, approx,
    compact_ascii_indexed, verify,
};
use std::cmp::Reverse;
use std::collections::BTreeMap;

fn capped(plan: &QueryPlan, score: u16) -> u16 {
    if plan.fragments.iter().all(|f| f.ubiquitous) || plan.fragments.iter().all(|f| f.idf_bp == 0) {
        score.min(plan.accept_threshold.saturating_sub(1))
    } else {
        score
    }
}

fn alias(plan: &QueryPlan, c: &Candidate) -> Option<Verified> {
    let hit = c.alias.as_ref()?;
    let span = hit.span;
    if c.branch != Branch::E
        || (hit.matched_by == AliasMatch::Compact && !plan.tamil_only)
        || span.start >= span.end
        || c.original_text.get(span.start..span.end).is_none()
    {
        return None;
    }
    Some(Verified {
        tier: Tier::Alias,
        spans: vec![span],
        evidence: vec![Evidence::ApprovedAlias],
    })
}

fn line(plan: &QueryPlan, c: &Candidate) -> Option<RankedLine> {
    // Verification always outranks an alias or an approximate hit. When
    // capped, every fragment is ubiquitous or weightless, so a lower tier
    // cannot beat it even after applying the cap.
    let (tier, match_kind, score, spans, evidence) =
        if let Some(v) = verify(plan, &c.original_text).or_else(|| alias(plan, c)) {
            let (base, kind) = match v.tier {
                Tier::ExactOriginal => (9500, MatchKind::Literal),
                Tier::ExactNormalized => (9000, MatchKind::Literal),
                Tier::Compact => (8500, MatchKind::Compact),
                Tier::SandhiRule => (8000, MatchKind::Sandhi),
                Tier::Alias => (7500, MatchKind::Alias),
                Tier::Approximate => return None,
            };
            // All verified and alias matches have coverage 10000.
            (v.tier, kind, capped(plan, base + 499), v.spans, v.evidence)
        } else if c.branch == Branch::C {
            let variant = plan.skeleton_variants.get(c.variant_index?)?;
            let a = approx::score(plan, c, variant)?;
            (
                Tier::Approximate,
                MatchKind::Transliteration,
                a.score,
                a.spans,
                a.evidence,
            )
        } else {
            return None;
        };
    Some(RankedLine {
        line_id: c.line_id,
        song_id: c.song_id,
        song_number: c.song_number.clone(),
        line_no: c.line_no,
        source_revision: c.source_revision,
        tier,
        match_kind,
        score,
        spans,
        evidence,
    })
}

/// Check a real boundary rather than an arbitrary substring of a joined song.
/// Each side must contribute enough material for a trigram anchor.
fn joined(plan: &QueryPlan, a: &Candidate, b: &Candidate) -> bool {
    if a.source_revision != b.source_revision || a.line_no.checked_add(1) != Some(b.line_no) {
        return false;
    }
    let (Some(first), Some(last)) = (plan.fragments.first(), plan.fragments.last()) else {
        return false;
    };
    if plan.tamil_only {
        let (left, lu) = compact_ascii_indexed(&a.keys.normalized);
        let (right, ru) = compact_ascii_indexed(&b.keys.normalized);
        let crosses = |x: &str, y: &str| {
            x.len() >= 3
                && y.len() >= 3
                && left.ends_with(x)
                && right.starts_with(y)
                && lu.iter().any(|u| u.code.start == left.len() - x.len())
                && ru.iter().any(|u| u.code.end == y.len())
        };
        let Some(key) = plan.compact_patterns.first().map(|v| v.text.as_str()) else {
            return false;
        };
        if plan.fragments.len() == 2 && plan.original.trim().contains(char::is_whitespace) {
            return first
                .compact
                .as_deref()
                .zip(last.compact.as_deref())
                .is_some_and(|(x, y)| crosses(x, y));
        }
        key.len() >= 8
            && key.is_ascii()
            && (3..=key.len() - 3).any(|i| crosses(&key[..i], &key[i..]))
    } else {
        let key = &first.skeleton;
        if !plan.fuzzy_enabled || plan.fragments.len() != 1 || key.len() < 8 {
            return false;
        }
        // Folding a digraph or a doubled letter may span the boundary.
        let roman = format!("{} {}", a.keys.roman_key, b.keys.roman_key);
        let mut sides = vec![Some(1); roman.len()];
        sides[..a.keys.roman_key.len()].fill(Some(0));
        let (joint, provenance) = crate::roman_skeleton_indexed(&roman, &sides);
        joint
            .as_bytes()
            .windows(key.len())
            .enumerate()
            .any(|(start, bytes)| {
                bytes == key.as_bytes()
                    && provenance[start + 2].end == 1
                    && provenance[start + key.len() - 3].start == 1
            })
    }
}

fn cross_line(
    plan: &QueryPlan,
    lines: &[&Candidate],
    poll: &mut dyn FnMut(),
) -> Option<RankedSong> {
    let first = lines.first()?;
    let count = plan.fragments.len();
    if count == 1 || (count == 2 && plan.tamil_only) {
        let pair = lines.windows(2).find(|p| {
            poll();
            joined(plan, p[0], p[1])
        });
        if let Some(pair) = pair {
            return Some(RankedSong {
                song_id: first.song_id,
                song_number: first.song_number.clone(),
                score: capped(plan, if plan.tamil_only { 7000 } else { 6000 }),
                match_kind: MatchKind::CrossLine,
                supporting_line_ids: pair.iter().map(|c| c.line_id).collect(),
                supporting_line_nos: pair.iter().map(|c| c.line_no).collect(),
            });
        }
        if count == 1 {
            return None;
        }
    }
    let version = tamil_core::RulesVersion::try_from(plan.rules_version).ok()?;
    let mut whole_word = false;
    let mut compact = vec![None; count];
    let mut latest: [Option<&Candidate>; 2] = [None; 2];
    let mut adjacent = None;
    let mut any = vec![None; count];
    for &line in lines {
        poll();
        let (code, units) = compact_ascii_indexed(&line.keys.normalized);
        let mut all = true;
        for (i, f) in plan.fragments.iter().enumerate() {
            let exact = f
                .compact
                .as_ref()
                .is_some_and(|p| find_compact(&code, &units, p).is_some());
            let matched = exact
                || (plan.fuzzy_enabled
                    && f.skeleton.len() >= 3
                    && line.keys.roman_skeleton.contains(&f.skeleton)
                    && (!plan.tamil_only
                        || line
                            .keys
                            .roman_key
                            .split_whitespace()
                            .any(|word| crate::roman_skeleton(word).starts_with(&f.skeleton))));
            all &= matched;
            // The caller sorts by line_no, so the first verifier is the winner.
            if matched {
                any[i].get_or_insert(line);
            }
            if exact {
                if plan.tamil_only && !whole_word {
                    whole_word = plan.tokens.get(f.token_index).is_some_and(|token| {
                        tamil_core::tokenize(&line.original_text, version)
                            .iter()
                            .any(|w| w.text == token.text)
                    });
                }
                compact[i].get_or_insert(line);
                // Sorted lines make the most recent occurrence sufficient,
                // even when one fragment occurs again later in the song.
                if plan.tamil_only && count == 2 && adjacent.is_none() {
                    latest[i] = Some(line);
                    if latest[1 - i].is_some_and(|other| line.line_no.abs_diff(other.line_no) == 1)
                    {
                        adjacent = Some(latest);
                    }
                }
            }
        }
        if all {
            return None;
        }
    }
    // Skeleton collisions alone are insufficient evidence for a Tamil
    // phrase assembled from different lines.
    // Adjacent lyric fragments can be prefixes of compounds. Require a
    // whole word only for distant evidence, where incidental hits are common.
    if let Some(pair) = adjacent {
        compact.copy_from_slice(&pair);
    } else if plan.tamil_only && !whole_word {
        return None;
    }
    let (base, support) = if compact.iter().all(Option::is_some) {
        (7000, compact)
    } else {
        (6000, any)
    };
    let mut song = RankedSong {
        song_id: first.song_id,
        song_number: first.song_number.clone(),
        score: capped(plan, base),
        match_kind: MatchKind::CrossLine,
        supporting_line_ids: Vec::new(),
        supporting_line_nos: Vec::new(),
    };
    for verifier in support {
        let c = verifier?;
        append_support(&mut song, c.line_id, c.line_no);
    }
    Some(song)
}

/// The best pair of consecutive lines that a misspelled Latin query runs
/// across. `candidates` holds one song in input order.
fn approximate_crossing(
    words: &approx::Words,
    candidates: &[&Candidate],
    poll: &mut dyn FnMut(),
) -> Option<RankedSong> {
    // Several branches can fetch one line. The first candidate stands for it.
    let mut lines = BTreeMap::new();
    for &c in candidates {
        lines.entry((c.source_revision, c.line_no)).or_insert(c);
    }
    let lines: Vec<_> = lines.into_values().collect();
    let follows = |a: &Candidate, b: &Candidate| {
        a.source_revision == b.source_revision
            && a.line_no.checked_add(1) == Some(b.line_no)
            && a.line_id != b.line_id
    };
    let mut best: Option<(u16, &[&Candidate])> = None;
    // The second line of one pair is often the first line of the next.
    let mut previous = None;
    for pair in lines.windows(2) {
        poll();
        let (a, b) = (pair[0], pair[1]);
        if !follows(a, b) {
            previous = None;
            continue;
        }
        let first = previous.unwrap_or_else(|| words.sides(&a.keys.roman_skeleton, poll));
        let second = words.sides(&b.keys.roman_skeleton, poll);
        if let Some(score) = words.crossing(&first, &second)
            && best.is_none_or(|(top, _)| score > top)
        {
            best = Some((score, pair));
        }
        previous = Some(second);
    }
    let (score, pair) = best?;
    // A second line that adds nothing is no crossing.
    if lines
        .iter()
        .any(|c| words.alone(&c.keys.roman_skeleton, poll) >= Some(score))
    {
        return None;
    }
    Some(RankedSong {
        song_id: pair[0].song_id,
        song_number: pair[0].song_number.clone(),
        score,
        match_kind: MatchKind::CrossLine,
        supporting_line_ids: pair.iter().map(|c| c.line_id).collect(),
        supporting_line_nos: pair.iter().map(|c| c.line_no).collect(),
    })
}

fn append_support(song: &mut RankedSong, id: i64, no: i32) {
    if !song.supporting_line_ids.contains(&id) {
        song.supporting_line_ids.push(id);
        song.supporting_line_nos.push(no);
    }
}

fn songs(
    plan: &QueryPlan,
    results: &[RankedLine],
    candidates: &[Candidate],
    poll: &mut dyn FnMut(),
) -> Vec<RankedSong> {
    let mut songs = BTreeMap::new();
    for r in results {
        let song = songs.entry(r.song_id).or_insert_with(|| RankedSong {
            song_id: r.song_id,
            song_number: r.song_number.clone(),
            score: r.score,
            match_kind: r.match_kind,
            supporting_line_ids: Vec::new(),
            supporting_line_nos: Vec::new(),
        });
        // Each result has already been deduplicated. Preserve result order.
        song.supporting_line_ids.push(r.line_id);
        song.supporting_line_nos.push(r.line_no);
    }
    if !plan.fragments.is_empty() {
        let words = approx::Words::of(plan);
        let mut groups = BTreeMap::new();
        for c in candidates
            .iter()
            .filter(|c| c.branch == Branch::D || words.is_some())
        {
            groups.entry(c.song_id).or_insert_with(Vec::new).push(c);
        }
        for (id, lines) in groups {
            let mut exact: Vec<_> = lines
                .iter()
                .copied()
                .filter(|c| c.branch == Branch::D)
                .collect();
            exact.sort_by_key(|c| c.line_no);
            let accepted = |song: &RankedSong| song.score >= plan.accept_threshold;
            let cross = cross_line(plan, &exact, poll)
                .filter(accepted)
                .or_else(|| approximate_crossing(words.as_ref()?, &lines, poll).filter(accepted));
            let Some(cross) = cross else {
                continue;
            };
            if let Some(song) = songs.get_mut(&id) {
                if cross.score > song.score {
                    song.score = cross.score;
                    song.match_kind = cross.match_kind;
                    for (line_id, no) in cross
                        .supporting_line_ids
                        .into_iter()
                        .zip(cross.supporting_line_nos)
                    {
                        append_support(song, line_id, no);
                    }
                }
            } else {
                songs.insert(id, cross);
            }
        }
    }
    let mut out: Vec<_> = songs.into_values().collect();
    out.sort_by_key(|s| (Reverse(s.score), s.song_id));
    out
}

/// Rank the candidate union with one entry per line. No I/O or external
/// statistics are needed. Native result spans index the original UTF-8 text.
pub fn rank(plan: &QueryPlan, candidates: &[Candidate]) -> Ranking {
    rank_with_sources(plan, candidates).0
}

/// [`rank`], calling `poll` before the work on each candidate. The PostgreSQL
/// extension checks for cancellation there. `poll` cannot change the result.
#[doc(hidden)]
pub fn rank_polled(plan: &QueryPlan, candidates: &[Candidate], poll: &mut dyn FnMut()) -> Ranking {
    ranked(plan, candidates, poll).0
}

/// The variant and trigram distance that [`rank`] charged an approximate hit
/// for. A verified repair has no distance. For `tamil_explain_match`.
#[doc(hidden)]
pub fn approximate_charge<'a>(
    plan: &'a QueryPlan,
    candidate: &Candidate,
) -> Option<(&'a Variant, Option<u16>)> {
    let variant = plan.skeleton_variants.get(candidate.variant_index?)?;
    approx::score(plan, candidate, variant).map(|a| (a.variant, a.distance))
}

/// Give span adapters the source selected by the same C10 tie-breaks as the
/// ranking. Reconstructing it from the line ID and revision can be ambiguous
/// when the caller supplies conflicting candidates.
#[doc(hidden)]
pub fn rank_with_sources<'a>(
    plan: &QueryPlan,
    candidates: &'a [Candidate],
) -> (Ranking, BTreeMap<i64, &'a str>) {
    ranked(plan, candidates, &mut || {})
}

fn ranked<'a>(
    plan: &QueryPlan,
    candidates: &'a [Candidate],
    poll: &mut dyn FnMut(),
) -> (Ranking, BTreeMap<i64, &'a str>) {
    let mut best = BTreeMap::new();
    for c in candidates {
        poll();
        let Some(hit) = line(plan, c) else {
            continue;
        };
        // Retrieval metadata only breaks ties for the tier that used it.
        let (variant, alias_id) = match hit.tier {
            Tier::Approximate => (
                c.variant_index
                    .and_then(|i| plan.skeleton_variants.get(i).map(|v| (v.cost, i))),
                None,
            ),
            Tier::Alias => (None, c.alias.as_ref().map(|a| a.alias_id)),
            _ => (None, None),
        };
        let key = (Reverse(hit.score), hit.tier, variant, alias_id);
        // Do not overwrite on equality: input order is the last tie-breaker.
        if best.get(&c.line_id).is_none_or(|(prev, _, _)| key < *prev) {
            best.insert(c.line_id, (key, hit, c.original_text.as_str()));
        }
    }
    let (mut results, sources): (Vec<_>, BTreeMap<_, _>) = best
        .into_values()
        .map(|(_, hit, text)| {
            let id = hit.line_id;
            (hit, (id, text))
        })
        .unzip();
    results.sort_by_key(|r| (Reverse(r.score), r.tier, r.song_id, r.line_no));
    let accepted = results.partition_point(|r| r.score >= plan.accept_threshold);
    let songs = songs(plan, &results[..accepted], candidates, poll);
    let ranking = if accepted == 0 && songs.is_empty() {
        results.truncate(3);
        Ranking {
            status: RankStatus::NoConfidentMatch,
            results: vec![],
            songs,
            suggestions: results,
        }
    } else {
        results.truncate(accepted);
        Ranking {
            status: RankStatus::Ok,
            results,
            songs,
            suggestions: vec![],
        }
    };
    (ranking, sources)
}
