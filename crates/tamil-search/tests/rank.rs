//! Focused contract assertions over the independent T4.0 inputs.
use serde::Deserialize;
use tamil_search::ByteSpan;
use tamil_search::{
    Candidate, Evidence::*, MatchKind, QueryPlan, RankStatus, Ranking, RulesVersion, TermStats,
    Tier, plan_query, rank, rank_polled,
};

#[derive(Deserialize)]
struct Input {
    plan: QueryPlan,
    candidates: Vec<Candidate>,
}
fn input(id: usize) -> Input {
    let key = format!("rank-{id:03}");
    let line = include_str!("../../../fixtures/ranking/v1.jsonl")
        .lines()
        .find(|l| l.contains(&format!("\"{key}\"")))
        .unwrap();
    serde_json::from_str(line).unwrap()
}
fn run(id: usize) -> Ranking {
    let case = input(id);
    rank(&case.plan, &case.candidates)
}

#[test]
fn approximate_score_golden() {
    assert_eq!(run(7).results[0].score, 6873);
}
#[test]
fn approximate_span_golden() {
    assert_eq!(run(7).results[0].spans, [ByteSpan::from(0..55)]);
}
#[test]
fn compound_line_matches_split_query() {
    let mut c = input(7);
    c.candidates[0].skeleton_distance_bp = Some(0);
    let hit = &rank(&c.plan, &c.candidates).results[0];
    assert_eq!(hit.score, 6999); // only reachable with full coverage and order
    assert!(hit.evidence.contains(&OrderedTerms));
}
#[test]
fn single_token_query_order_is_full() {
    let hit = &run(9).results[0];
    assert_eq!(hit.score, 6999);
    assert!(!hit.evidence.contains(&OrderedTerms));
    assert_eq!(hit.spans, [ByteSpan::from(34..77)]);
}
#[test]
fn exact_beats_approximate() {
    let r = run(8);
    assert_eq!(r.results[0].tier, Tier::ExactOriginal);
    assert_eq!(r.results[5].tier, Tier::Approximate);
}
#[test]
fn verified_bonus_is_499_scaled() {
    for (i, base) in [9500, 9000, 8500, 8000, 7500].into_iter().enumerate() {
        assert_eq!(run(8).results[i].score, base + 499);
    }
}
#[test]
fn palli_tamil_prefers_exact_spelling() {
    let plan = plan_query("பள்ளி", RulesVersion::V1, &TermStats::empty()).unwrap();
    let r = rank(&plan, &input(18).candidates);
    assert_eq!(r.results[0].song_number, "S2");
    assert_eq!(r.results[0].tier, Tier::ExactOriginal);
}
#[test]
fn palli_latin_returns_both() {
    assert_eq!(
        run(18)
            .results
            .iter()
            .map(|r| r.song_number.as_str())
            .collect::<Vec<_>>(),
        ["S2", "S3"]
    );
}
#[test]
fn ubiquitous_term_alone_abstains() {
    let r = run(16);
    assert_eq!(r.status, RankStatus::NoConfidentMatch);
    assert_eq!(r.suggestions[0].score, 4999);
    assert_eq!(run(29).suggestions.len(), 3);
}
#[test]
fn rare_term_at_20_percent_not_capped() {
    assert_eq!(run(18).results[0].score, 6649);
}
#[test]
fn zero_total_idf_caps() {
    assert_eq!(run(20).suggestions[0].score, 4999);
}
#[test]
fn dedup_keeps_best_per_line() {
    assert_eq!(run(22).results.len(), 2);
    assert_eq!(run(24).results[0].spans, [ByteSpan::from(0..12)]);
    assert_eq!(run(25).results[0].spans, [ByteSpan::from(0..34)]);
}
#[test]
fn two_aliases_same_line_lower_alias_id_wins() {
    let r = run(26);
    assert_eq!(r.results[0].spans, [ByteSpan::from(0..33)]);
    assert_eq!(r.results[1].spans, [ByteSpan::from(34..55)]);
}
#[test]
fn ties_break_by_song_then_line() {
    assert_eq!(
        run(27)
            .results
            .iter()
            .map(|l| l.line_id)
            .collect::<Vec<_>>(),
        [2001, 2002, 2003, 1001]
    );
}
#[test]
fn short_query_needs_6500() {
    assert_eq!(run(14).results[0].score, 6500);
    assert_eq!(run(15).suggestions[0].score, 6499);
}
#[test]
fn cross_line_song_scores_7000_compact_6000_skeleton() {
    assert_eq!(run(31).songs[0].score, 7000);
    assert_eq!(run(32).songs[0].score, 6000);
}
#[test]
fn cross_line_requires_two_lines() {
    assert!(run(34).songs.is_empty());
}
#[test]
fn cross_line_all_ubiquitous_capped() {
    assert!(run(35).songs.is_empty());
    assert_eq!(run(35).status, RankStatus::NoConfidentMatch);
}
#[test]
fn song_only_success_status_ok() {
    let r = run(31);
    assert!(r.results.is_empty() && r.suggestions.is_empty());
    assert_eq!(r.status, RankStatus::Ok);
    assert_eq!(r.songs[0].supporting_line_nos, [1, 2]);
}
#[test]
fn cross_line_merges_with_line_result() {
    let r = run(36);
    assert_eq!(r.songs[0].match_kind, MatchKind::CrossLine);
    assert_eq!(r.songs[1].match_kind, MatchKind::Transliteration);
}
#[test]
fn evidence_table() {
    for (i, kind) in [
        LiteralSubstring,
        LiteralSubstring,
        CompactSubstring,
        GeminationVariant,
        ElisionVariant,
        ApprovedAlias,
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(run(i + 1).results[0].evidence, [kind]);
    }
    assert_eq!(
        run(7).results[0].evidence,
        [OrderedTerms, RomanSkeleton, TokenCoverage]
    );
    assert!(run(40).suggestions[0].evidence.contains(&RareTerm));
    assert!(!run(40).suggestions[1].evidence.contains(&RareTerm));
}
#[test]
fn elision_variant_weights_use_max_source_idf() {
    let mut case = input(39);
    let expected = rank(&case.plan, &case.candidates);
    assert_eq!(expected.results[0].score, 5004);
    assert!(expected.results[0].evidence.contains(&RareTerm));
    // CR-9: the second source can carry the larger weight on elision.
    let (head, tail) = case.plan.fragments.split_at_mut(1);
    std::mem::swap(&mut head[0].idf_bp, &mut tail[0].idf_bp);
    std::mem::swap(&mut head[0].ubiquitous, &mut tail[0].ubiquitous);
    assert_eq!(rank(&case.plan, &case.candidates), expected);
}
#[test]
fn invalid_alias_span_ignored() {
    assert_eq!(run(37), rank(&input(37).plan, &[]));
}
#[test]
fn compact_alias_on_mixed_query_not_alias_tier() {
    let r = run(38);
    assert_eq!(r.results.len(), 1);
    assert_eq!(r.results[0].line_id, 6002);
}

#[test]
fn one_skeleton_match_encloses_intervening_tokens_but_two_matches_do_not() {
    for middle in ["12", "h"] {
        let text = format!("முருகன் {middle} வழிபாடு");
        let mut candidate = input(7).candidates.remove(0);
        candidate.original_text = text.clone();
        candidate.keys = tamil_search::line_keys(&text, RulesVersion::V1).unwrap();
        candidate.skeleton_distance_bp = Some(0);
        let spans = |query: &str| {
            let plan = plan_query(query, RulesVersion::V1, &TermStats::empty()).unwrap();
            rank(&plan, std::slice::from_ref(&candidate))
                .results
                .remove(0)
                .spans
        };
        assert_eq!(spans("muruganvazhipaadu"), [ByteSpan::from(0..text.len())]);
        let last = text.find("வழிபாடு").unwrap();
        assert_eq!(
            spans("murugan vazhipaadu"),
            [
                ByteSpan::from(0.."முருகன்".len()),
                ByteSpan::from(last..text.len())
            ]
        );
    }
}

#[test]
fn verified_ties_use_input_order_even_across_branches() {
    let mut case = input(1);
    let mut earlier = case.candidates[0].clone();
    earlier.branch = tamil_search::Branch::C;
    earlier.variant_index = Some(0);
    earlier.skeleton_distance_bp = Some(0);
    case.candidates[0].source_revision = 2;
    case.candidates.insert(0, earlier);
    let first = rank(&case.plan, &case.candidates);
    assert_eq!(first.results[0].tier, Tier::ExactOriginal);
    assert_eq!(first.results[0].source_revision, 1);
    case.candidates.reverse();
    assert_eq!(
        rank(&case.plan, &case.candidates).results[0].source_revision,
        2
    );
}

#[test]
fn alias_tie_break_ignores_unrelated_variant_index() {
    let mut case = input(26);
    case.candidates[1].variant_index = Some(0);
    assert_eq!(rank(&case.plan, &case.candidates), run(26));
}

#[test]
fn crossing_requires_two_adjacent_lyrics_at_the_same_revision() {
    let mut case = input(31);
    case.plan = plan_query("திருநகைஅத்திக்கிறை", RulesVersion::V1, &TermStats::empty()).unwrap();
    case.candidates.sort_by_key(|c| c.line_no);
    let search = |lines: &[Candidate]| rank(&case.plan, lines).songs;
    assert_eq!(search(&case.candidates)[0].supporting_line_nos, [1, 2]);
    case.candidates[1].line_no += 1;
    assert!(search(&case.candidates).is_empty());
    case.candidates[1].line_no -= 1;
    case.candidates[1].source_revision += 1;
    assert!(search(&case.candidates).is_empty());
}

fn approximate_case(query: &str, text: &str, distance: u16) -> Ranking {
    let mut candidate = input(7).candidates.remove(0);
    candidate.original_text = text.to_owned();
    candidate.keys = tamil_search::line_keys(text, RulesVersion::V1).unwrap();
    candidate.variant_index = Some(0);
    candidate.skeleton_distance_bp = Some(distance);
    let plan = plan_query(query, RulesVersion::V1, &TermStats::empty()).unwrap();
    rank(&plan, &[candidate])
}

#[test]
fn repaired_words_need_corroboration() {
    let text = "kaalaana maalai";
    assert_eq!(
        approximate_case("kaanaa maalai", text, 4200).results.len(),
        1
    );
    assert!(
        approximate_case("kaanaa vayal", text, 4200)
            .results
            .is_empty()
    );
    assert!(
        approximate_case("mari kavita", "mani kavina", 6400)
            .results
            .is_empty()
    );
}

#[test]
fn long_joined_swap_requires_a_matching_second_word() {
    let query = "potohanakind";
    assert_eq!(
        approximate_case(query, "poothana kindra", 6600)
            .results
            .len(),
        1
    );
    assert!(
        approximate_case(query, "poothana villai", 6600)
            .results
            .is_empty()
    );
}

#[test]
fn shared_prefix_cannot_supply_the_missing_end_of_a_mixed_query() {
    let result = approximate_case("பாரவி muththapp", "பரவிமு னநுதின", 3333);
    assert!(result.results.is_empty());
}

#[test]
fn repeated_trigram_in_first_term_cannot_cover_a_missing_second_term() {
    let r = approximate_case("arunavelmuruka vel", "arunavelmuruka pul", 2000);
    assert!(
        r.results
            .iter()
            .chain(&r.suggestions)
            .all(|l| !l.evidence.contains(&OrderedTerms))
    );
}

#[test]
fn speculative_swap_does_not_steal_exact_evidence() {
    let r = approximate_case("maru mrau", "mrau", 1000);
    let hit = r.results.iter().chain(&r.suggestions).next().unwrap();
    assert!(!hit.evidence.contains(&OrderedTerms));
    assert_eq!(hit.spans, [ByteSpan::from(0..4)]);
}

#[test]
fn strong_repaired_prefix_outranks_a_loose_substring() {
    let repaired = approximate_case("thleithitumba", "theliththi dumbala", 5000);
    let loose = approximate_case("thleithitumba", "vilai thithumba", 3500);
    assert!(repaired.results[0].score > loose.results.first().map_or(0, |l| l.score));
    assert!(
        !approximate_case("kaorththey", "karoth theyni", 7400)
            .results
            .is_empty()
    );
}

#[test]
fn mixed_prefix_requires_a_word_boundary_and_confirming_second_word() {
    let q = "தண்ட nunda";
    assert!(!approximate_case(q, "தண்டே னுண்டே", 5000).results.is_empty());
    assert!(approximate_case(q, "தண்டே மலர்", 5000).results.is_empty());
}

#[test]
fn exact_words_take_precedence_over_a_repaired_prefix() {
    let result = approximate_case("mair kavi", "mari kavi mair kavi end", 1500);
    assert_eq!(result.results[0].spans, [ByteSpan::from(10..19)]);
}

#[test]
fn adjacent_compounds_allow_partial_terms() {
    let mut case = input(31);
    case.plan = plan_query("முத்தை சத்தி", RulesVersion::V1, &TermStats::empty()).unwrap();
    assert_eq!(rank(&case.plan, &case.candidates).songs[0].score, 7000);
    case.candidates[0].line_no += 20;
    assert!(rank(&case.plan, &case.candidates).songs.is_empty());
}

#[test]
fn later_adjacent_compounds_supply_both_supporting_lines() {
    let mut case = input(31);
    case.plan = plan_query("முத்தை சத்தி", RulesVersion::V1, &TermStats::empty()).unwrap();
    case.candidates.sort_by_key(|c| c.line_no);
    let mut repeated = case.candidates[0].clone();
    repeated.line_id += 100;
    repeated.line_no = 8;
    case.candidates[1].line_no = 9;
    case.candidates.push(repeated);
    assert_eq!(
        rank(&case.plan, &case.candidates).songs[0].supporting_line_nos,
        [8, 9]
    );
}

#[test]
fn distant_whole_word_can_end_in_punctuation() {
    let mut case = input(31);
    case.plan = plan_query("முத்தை சத்தி", RulesVersion::V1, &TermStats::empty()).unwrap();
    case.candidates.sort_by_key(|c| c.line_no);
    case.candidates[1].line_no = 9;
    for text in ["முத்தை,", "முத்தை."] {
        case.candidates[0].original_text = text.into();
        case.candidates[0].keys = tamil_search::line_keys(text, RulesVersion::V1).unwrap();
        assert_eq!(rank(&case.plan, &case.candidates).songs[0].score, 7000);
    }
}

#[test]
fn repaired_two_word_prefix_must_still_have_seven_folded_letters() {
    let r = approximate_case("kala vin", "kaal vinai", 5000);
    assert!(r.results.iter().all(|line| line.score < 6899));
}

#[test]
fn deletion_in_a_short_interior_word_has_full_line_support() {
    let text = "malar vele kumaran";
    let r = approximate_case("malar vle kumaran", text, 2700);
    assert!(r.results[0].evidence.contains(&OrderedTerms));
    assert_eq!(r.results[0].spans, [ByteSpan::from(0..text.len())]);
    let r = approximate_case("malar pul kumaran", text, 2700);
    assert!(
        r.results
            .iter()
            .all(|hit| !hit.evidence.contains(&OrderedTerms))
    );
}

#[test]
fn transliteration_repair_needs_independent_neighbouring_evidence() {
    for (query, text) in [
        ("nylamu malar", "njaalamu malar"),
        ("seithu malar", "seviththu malar"),
        ("nyaa malar kumaran", "njaana malar kumaran"),
    ] {
        let result = approximate_case(query, text, 3000);
        assert!(result.results[0].evidence.contains(&OrderedTerms));
        assert_eq!(result.results[0].spans, [ByteSpan::from(0..text.len())]);
    }
    assert!(
        approximate_case("nylamu malar", "njaalamu nilavu", 4000)
            .results
            .is_empty()
    );
}

#[test]
fn mixed_vowel_completion_checks_the_actual_next_word() {
    let query = "பொற்ப vaichche";
    assert!(
        !approximate_case(query, "பொற்பூ வைச்சீ", 5700)
            .results
            .is_empty()
    );
    assert!(
        approximate_case(query, "பொற்பூ மலர்", 5700)
            .results
            .is_empty()
    );
    assert!(
        !approximate_case("பூசலிட duchch", "பூசலிட் டுச்ச", 5000)
            .results
            .is_empty()
    );
    // Short Tamil evidence can still score normally, but may not
    // trigger the special three-character mixed prefix recovery.
    let short = approximate_case("பத்த duchch", "பத்தே டுச்ச", 5700);
    assert!(short.results.iter().all(|hit| hit.score < 6899));
}

#[test]
fn tamil_pair_recovery_preserves_signs_and_second_word() {
    let text = "போகஇந்த் ராதிசிலை";
    let result = approximate_case("மோகஇந்த் ராதிசிலை", text, 2500);
    assert_eq!(result.results[0].spans, [ByteSpan::from(0..text.len())]);
    assert!(
        approximate_case("மோகஇந்த் மலர்வனம்", text, 2500)
            .results
            .is_empty()
    );
}

#[test]
fn shared_consonant_recovery_requires_two_letters_of_the_second_word() {
    let repaired = approximate_case("vavyittuppo", "vaayvittup poso", 6400);
    assert_eq!(repaired.results[0].score, 6399);
    let wrong = approximate_case("vavyittuppo", "vaayvittup osai", 6400);
    assert!(wrong.results.iter().all(|l| l.score < 6399));
}

#[test]
fn malformed_tamil_gap_keeps_both_original_and_rejoined_readings() {
    let text = "மலர் குமரன் று\u{ba1}ங்கமி";
    for query in ["malar kumaran ru nmi", "malar kumaran rungmi"] {
        let response = approximate_case(query, text, 2500);
        assert!(response.results[0].evidence.contains(&OrderedTerms));
    }
}

#[test]
fn incomplete_retroflex_prefix_preserves_exact_opening_precedence() {
    let partial = approximate_case("chinthur", "சிந்துற்றெழு", 2857);
    let exact = approximate_case("chinthur", "சிந்துர", 1429);
    let unrelated = approximate_case("chinthur", "சிந்துவி", 2857);
    assert!(exact.results[0].score > partial.results[0].score);
    assert!(partial.results[0].score > unrelated.results[0].score);
}

// The PostgreSQL extension stops a cancelled ranking in `poll`, so both loops
// over the candidates have to call it, without changing any result.
#[test]
fn rank_polled_polls_every_loop_and_matches_rank() {
    let mut second_loop = false;
    for line in include_str!("../../../fixtures/ranking/v1.jsonl").lines() {
        let c: Input = serde_json::from_str(line).unwrap();
        let mut polls = 0;
        let got = rank_polled(&c.plan, &c.candidates, &mut || polls += 1);
        assert_eq!(got, rank(&c.plan, &c.candidates));
        assert!(polls >= c.candidates.len());
        second_loop |= polls > c.candidates.len();
    }
    assert!(second_loop);
}

// Building statistics is the other long loop that a caller can ask for.
#[test]
fn term_stats_new_polled_polls_every_term_and_matches_new() {
    let terms = vec![("முருகன்".to_owned(), 2), ("vel".to_owned(), 1)];
    let mut polls = 0;
    let got = TermStats::new_polled(3, terms.clone(), &mut || polls += 1);
    assert_eq!(got, TermStats::new(3, terms));
    assert_eq!(polls, 2);
}

// CR-15. Kural 296 as another project spells it: the glide is `i`, not `y`.
const PAIR: [&str; 2] = ["பொய்யாமை அன்ன புகழில்லை எய்யாமை", "எல்லா அறமும் தரும்"];
const PAIR_QUERY: &str = "poiyaamai anna pukazhillai eyyaamai ellaa aramun tharum";

/// Branch C hits on the lines of one song. No fixture distance matters to a crossing.
fn fetched(lines: &[&str]) -> Vec<Candidate> {
    lines
        .iter()
        .enumerate()
        .map(|(i, text)| Candidate {
            line_id: 100 + i as i64,
            line_no: 1 + i as i32,
            original_text: (*text).to_owned(),
            keys: tamil_search::line_keys(text, RulesVersion::V1).unwrap(),
            variant_index: Some(0),
            skeleton_distance_bp: Some(6000),
            ..input(7).candidates.remove(0)
        })
        .collect()
}
fn crossing(query: &str, candidates: &[Candidate]) -> Ranking {
    let plan = plan_query(query, RulesVersion::V1, &TermStats::empty()).unwrap();
    rank(&plan, candidates)
}

#[test]
fn misspelled_words_can_cross_two_lines() {
    let r = crossing(PAIR_QUERY, &fetched(&PAIR));
    assert_eq!(r.status, RankStatus::Ok);
    assert!(r.results.is_empty());
    assert_eq!(r.songs[0].match_kind, MatchKind::CrossLine);
    assert_eq!(r.songs[0].supporting_line_nos, [1, 2]);
    // 5000 + 999 * (4 + 6/4) / 7: `poiyamai` and `aramun` are inexact, and `ela` does not match.
    assert_eq!(r.songs[0].score, 5784);
}
#[test]
fn a_word_below_three_letters_does_not_prevent_a_crossing() {
    // Branch D needs a pattern for every word, and `oo` has none.
    let query = "poyyaamai anna pukazhillai oo eyyaamai ellaa aramum tharum";
    assert_eq!(crossing(query, &fetched(&PAIR)).songs.len(), 1);
}
#[test]
fn approximate_crossing_needs_consecutive_lines_of_one_revision() {
    let mut lines = fetched(&PAIR);
    lines[1].line_no += 1;
    assert!(crossing(PAIR_QUERY, &lines).songs.is_empty());
    lines[1].line_no -= 1;
    lines[1].source_revision += 1;
    assert!(crossing(PAIR_QUERY, &lines).songs.is_empty());
    lines[1].source_revision -= 1;
    lines[1].song_id += 1;
    assert!(crossing(PAIR_QUERY, &lines).songs.is_empty());
}
#[test]
fn approximate_crossing_keeps_the_word_order() {
    let swapped = "ellaa aramun tharum poiyaamai anna pukazhillai eyyaamai";
    assert!(crossing(swapped, &fetched(&PAIR)).songs.is_empty());
}
#[test]
fn each_line_of_an_approximate_crossing_needs_its_own_evidence() {
    // The second half belongs to another kural.
    let half = "poiyaamai anna pukazhillai eyyaamai kuzhavi marungin kizhavadhaakum";
    assert!(crossing(half, &fetched(&PAIR)).songs.is_empty());
    // One matching word on the second line is not enough.
    let one = "poiyaamai anna pukazhillai eyyaamai kuzhavi marungin tharum";
    assert!(crossing(one, &fetched(&PAIR)).songs.is_empty());
    assert!(
        crossing("pukazhillai eyyaamai ellaa", &fetched(&PAIR))
            .songs
            .is_empty()
    );
}
#[test]
fn approximate_crossing_does_not_apply_to_tamil_words() {
    let mixed = "பொய்யாமைய் anna pukazhillai eyyaamai ellaa aramun tharum";
    assert!(crossing(mixed, &fetched(&PAIR)).songs.is_empty());
}
#[test]
fn approximate_crossing_is_capped_for_ubiquitous_words() {
    let mut plan = plan_query(PAIR_QUERY, RulesVersion::V1, &TermStats::empty()).unwrap();
    for f in &mut plan.fragments {
        f.ubiquitous = true;
    }
    assert!(rank(&plan, &fetched(&PAIR)).songs.is_empty());
    for f in &mut plan.fragments {
        (f.ubiquitous, f.idf_bp) = (false, 0);
    }
    assert!(rank(&plan, &fetched(&PAIR)).songs.is_empty());
}
#[test]
fn an_exact_crossing_scores_above_an_approximate_one() {
    let exact = "poyyaamai anna pukazhillai eyyaamai ellaa aramum tharum";
    let score = |branch| {
        let mut lines = fetched(&PAIR);
        for c in &mut lines {
            (c.branch, c.skeleton_distance_bp, c.variant_index) = branch;
        }
        crossing(exact, &lines).songs[0].score
    };
    assert_eq!(score((tamil_search::Branch::D, None, None)), 6000);
    // 5000 + 999 * 6 / 7. The skeleton folds `ellaa aramum` to `elaramum`. Going backwards,
    // `aramum` takes the shared `a`, so `ela` does not match.
    assert_eq!(score((tamil_search::Branch::C, Some(6000), Some(0))), 5856);
}
#[test]
fn the_best_pair_of_a_song_wins_and_duplicates_are_ignored() {
    let mut lines = fetched(&["பொய்யாமை அன்ன புகழில்லை", "எல்லா அறமும் தரும்", PAIR[0], PAIR[1]]);
    lines.push(lines[2].clone());
    assert_eq!(
        crossing(PAIR_QUERY, &lines).songs[0].supporting_line_nos,
        [3, 4]
    );
}

/// Ranks lines with statistics in which each of `common` is in every one of 100 lines.
fn crossing_with(common: &[&str], query: &str, candidates: &[Candidate]) -> Ranking {
    let terms = common.iter().map(|t| ((*t).to_owned(), 100)).collect();
    let stats = TermStats::new(100, terms).unwrap();
    let plan = plan_query(query, RulesVersion::V1, &stats).unwrap();
    rank(&plan, candidates)
}
/// A song can also be listed for one of its lines alone.
fn crosses(r: &Ranking) -> bool {
    r.songs.iter().any(|s| s.match_kind == MatchKind::CrossLine)
}
#[test]
fn each_line_of_an_approximate_crossing_needs_a_distinctive_word() {
    let common = ["முருகா", "வேலா"];
    let refrain = fetched(&["முருகா வேலா", "முருகா வேலா"]);
    // `a` is too short to be evidence, and `velan` is only close to a common word.
    for query in [
        "muruga vela muruga vela",
        "muruga vela muruga vela a",
        "muruga velan muruga vela",
    ] {
        assert!(
            !crosses(&crossing_with(&common, query, &refrain)),
            "{query}"
        );
    }
    // The second line is distinctive, the first is not.
    let half = fetched(&["முருகா வேலா", PAIR[1]]);
    let query = "muruga vela ellaa aramun tharum";
    assert!(crossing_with(&common, query, &half).songs.is_empty());
    assert_eq!(crossing(query, &half).songs.len(), 1);
}
#[test]
fn a_line_that_matches_as_much_alone_prevents_an_approximate_crossing() {
    // The first line holds the whole query, so the second adds nothing.
    let mut lines = fetched(&["முருகா வேலா சரவண பவ", "சரவண பவ"]);
    for c in &mut lines {
        (c.branch, c.skeleton_distance_bp, c.variant_index) = (tamil_search::Branch::D, None, None);
    }
    assert!(
        crossing("muruga vela saravana pava", &lines)
            .songs
            .is_empty()
    );
    let refrain = fetched(&["முருகா வேலா", "முருகா வேலா"]);
    assert!(!crosses(&crossing("muruga velan muruga vela", &refrain)));
    let alike = fetched(&["சிங்கார வேலா அலங்கார வேலா", "சிங்கார முகமே அலங்கார அழகே"]);
    for query in ["sing along sing along", "sing along and sing along"] {
        assert!(crossing(query, &alike).songs.is_empty(), "{query}");
    }
}
#[test]
fn an_approximate_crossing_ignores_conflicting_candidates() {
    // Another revision between the two lines, and a second text for line 2.
    let mut lines = fetched(&PAIR);
    let mut stale = lines[0].clone();
    (stale.line_id, stale.source_revision) = (200, stale.source_revision + 1);
    lines.insert(1, stale);
    let mut other = fetched(&["முருகா", "முருகா"]).remove(1);
    other.line_id = 201;
    lines.push(other);
    assert_eq!(
        crossing(PAIR_QUERY, &lines).songs[0].supporting_line_ids,
        [100, 101]
    );
}
#[test]
fn an_approximate_crossing_needs_ascii_skeletons() {
    // `plan_query` never makes such a plan, but a caller can pass one.
    let mut plan =
        plan_query("abcd abcd abcd abcd", RulesVersion::V1, &TermStats::empty()).unwrap();
    for t in &mut plan.skeleton_variants[0].tokens {
        t.skeleton = "éé".to_owned();
    }
    let mut lines = fetched(&PAIR);
    for c in &mut lines {
        c.keys.roman_skeleton = "éééé".to_owned();
    }
    assert!(rank(&plan, &lines).songs.is_empty());
}

/// One song of `n` holds the opening line, and every song has `common`.
fn small_edition(query: &str, n: u32, candidate: usize) -> Ranking {
    let case = input(candidate);
    let mut terms: Vec<(String, u32)> = ["முத்தைத்தரு", "பத்தித்", "திருநகை"]
        .map(|t| (t.to_owned(), 1))
        .into();
    terms.push(("பெருமாளே".to_owned(), n));
    let stats = TermStats::new(n, terms).unwrap();
    let plan = plan_query(query, RulesVersion::V1, &stats).unwrap();
    rank(&plan, &case.candidates)
}
#[test]
fn a_line_is_found_in_an_edition_of_any_size() {
    // CR-17. With 1 to 4 songs every word was in more than 20% of them.
    for n in 1..=30 {
        let exact = small_edition("முத்தைத்தரு பத்தித் திருநகை", n, 7);
        assert_eq!(exact.results[0].score, 9999, "exact, N = {n}");
        let word = small_edition("திருநகை", n, 7);
        assert_eq!(word.results[0].score, 9999, "one word, N = {n}");
        let latin = small_edition("muthai tharu pathi", n, 7);
        assert_eq!(latin.results[0].score, 6873, "Latin, N = {n}");
    }
}
#[test]
fn a_word_in_every_song_abstains_from_five_songs() {
    let case = input(16);
    let word = case.plan.original.as_str();
    for (n, status) in [
        (4, RankStatus::Ok),
        (5, RankStatus::NoConfidentMatch),
        (30, RankStatus::NoConfidentMatch),
    ] {
        assert_eq!(small_edition(word, n, 16).status, status, "N = {n}");
    }
}
#[test]
fn rare_term_needs_five_songs() {
    // An unseen word weighs 10000 at any size. Only 5 songs or more make it rare.
    for (n, rare) in [(1, false), (4, false), (5, true)] {
        let stats = TermStats::new(n, vec![]).unwrap();
        let plan = plan_query("muthai tharu pathi", RulesVersion::V1, &stats).unwrap();
        let r = rank(&plan, &input(7).candidates);
        assert_eq!(r.results[0].evidence.contains(&RareTerm), rare, "N = {n}");
    }
}
