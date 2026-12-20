//! C8 query plan, C13 rules bundle.
//!
//! Golden values come from `specs/contracts.md` C1, C8, C10, C13 and C18, or
//! are derived by hand from their tables; none were taken from this
//! implementation. The bundle hash is the output of
//! `shasum -a 256 resources/rules/v1/bundle.toml`.

use proptest::prelude::*;
use tamil_search::{
    AnalysisError, BUNDLE_SHA256, QueryPlan, RulesVersion, Script, TermStats, Variant, VariantKind,
    plan_query, plan_query_with_work,
};

const V1: RulesVersion = RulesVersion::V1;

fn plan(query: &str) -> QueryPlan {
    plan_query(query, V1, &TermStats::empty())
        .unwrap_or_else(|e| panic!("plan_query({query:?}) failed: {e}"))
}

/// `(text, cost, kind)` of each variant, in order.
fn rows(variants: &[Variant]) -> Vec<(&str, u16, VariantKind)> {
    variants
        .iter()
        .map(|v| (v.text.as_str(), v.cost, v.kind))
        .collect()
}

/// The `skeleton` of each variant token, in order.
fn token_skeletons(v: &Variant) -> Vec<&str> {
    v.tokens.iter().map(|t| t.skeleton.as_str()).collect()
}

use VariantKind::{Elision, Gemination, Literal, Spelling};

// ---------------------------------------------------------------------------
// C8 golden rows
// ---------------------------------------------------------------------------

#[test]
fn golden_01_tamil_gemination() {
    let p = plan("முத்தை தரு");
    assert_eq!(
        rows(&p.compact_patterns),
        [("muttYtaru", 0, Literal), ("muttYttaru", 300, Gemination)]
    );
    // The gemination duplicate is removed.
    assert_eq!(rows(&p.skeleton_variants), [("mutaitaru", 0, Literal)]);
}

#[test]
fn golden_02_tamil_elision() {
    let p = plan("அத்திக்கு இறை");
    assert_eq!(
        rows(&p.compact_patterns),
        [("xattikkuxiRY", 0, Literal), ("xattikkiRY", 400, Elision)]
    );
    assert_eq!(
        rows(&p.skeleton_variants),
        [("atikuirai", 0, Literal), ("atikirai", 400, Elision)]
    );
    assert_eq!(token_skeletons(&p.skeleton_variants[1]), ["atikirai"]);
}

#[test]
fn golden_03_not_adjacent() {
    let p = plan("அத்திக்கு, இறை");
    assert_eq!(rows(&p.compact_patterns), [("xattikkuxiRY", 0, Literal)]);
    assert_eq!(rows(&p.skeleton_variants), [("atikuirai", 0, Literal)]);
}

#[test]
fn golden_04_latin_spelling_and_elision() {
    let p = plan("aththikku irai");
    assert!(p.compact_patterns.is_empty());
    assert_eq!(
        rows(&p.skeleton_variants),
        [
            ("atikuirai", 0, Literal),
            ("atikuire", 300, Spelling),
            ("atikirai", 400, Elision),
        ]
    );
}

#[test]
fn golden_05_muthai_tharu_pathi() {
    let p = plan("muthai tharu pathi");
    assert!(p.compact_patterns.is_empty());
    assert_eq!(
        rows(&p.skeleton_variants),
        [
            ("mutaitarupati", 0, Literal),
            ("mutetarupati", 300, Spelling)
        ]
    );
    assert_eq!(
        token_skeletons(&p.skeleton_variants[0]),
        ["mutai", "taru", "pati"]
    );
    assert_eq!(
        token_skeletons(&p.skeleton_variants[1]),
        ["mute", "taru", "pati"]
    );
}

#[test]
fn golden_06_mixed() {
    let p = plan("muthai தரு");
    assert_eq!(rows(&p.compact_patterns), [("taru", 0, Literal)]);
    assert_eq!(
        rows(&p.skeleton_variants),
        [("mutaitaru", 0, Literal), ("mutetaru", 300, Spelling)]
    );
}

#[test]
fn mixed_query_no_cross_script_sandhi() {
    // C8 golden row 7: no gemination variant between Tamil and Latin.
    let p = plan("முத்தை tharu");
    assert_eq!(rows(&p.compact_patterns), [("muttY", 0, Literal)]);
    assert_eq!(rows(&p.skeleton_variants), [("mutaitaru", 0, Literal)]);
    assert!(
        p.compact_patterns
            .iter()
            .chain(&p.skeleton_variants)
            .all(|v| v.kind != Gemination)
    );
}

#[test]
fn elision_before_a_gives_inherent_vowel() {
    let p = plan("காட்டு அரசு");
    assert_eq!(
        rows(&p.compact_patterns),
        [("kATTuxaracu", 0, Literal), ("kATTaracu", 400, Elision)]
    );
    assert_eq!(
        rows(&p.skeleton_variants),
        [("katuarasu", 0, Literal), ("katarasu", 400, Elision)]
    );
    assert_eq!(p.compact_patterns[1].tokens[0].text, "காட்டரசு");
}

#[test]
fn no_latin_elision_after_non_ascii() {
    let p = plan("éu irai");
    assert!(p.compact_patterns.is_empty());
    assert_eq!(
        rows(&p.skeleton_variants),
        [("uirai", 0, Literal), ("uire", 300, Spelling)]
    );
}

#[test]
fn capped_kandam_example() {
    let p = plan("kandam pazham oattam thaye murugane");
    assert!(p.compact_patterns.is_empty());
    assert_eq!(
        rows(&p.skeleton_variants),
        [
            ("kantampalamoatamtayemurukane", 0, Literal),
            ("kantampalamoatumtayemurukane", 200, Spelling),
            ("kantampalumoatamtayemurukane", 200, Spelling),
            ("kantumpalamoatamtayemurukane", 200, Spelling),
            ("kantampalamoatamtayaimurukane", 300, Spelling),
            ("kantampalamoatamtayemurukanai", 300, Spelling),
            ("kantampalamotamtayemurukane", 400, Spelling),
            ("kantampalumoatumtayemurukane", 400, Spelling),
        ]
    );
}

// ---------------------------------------------------------------------------
// Limits (C1)
// ---------------------------------------------------------------------------

#[test]
fn query_too_long_201_scalars() {
    let q = "a".repeat(201);
    assert_eq!(
        plan_query(&q, V1, &TermStats::empty()),
        Err(AnalysisError::QueryTooLong { scalars: 201 })
    );
    // Tamil scalars count one each.
    let q = "க".repeat(201);
    assert_eq!(
        plan_query(&q, V1, &TermStats::empty()),
        Err(AnalysisError::QueryTooLong { scalars: 201 })
    );
    // 200 scalars after trimming White_Space is allowed.
    let q = format!(" \t\u{00A0}{}\u{3000}\n", "a".repeat(200));
    assert!(plan_query(&q, V1, &TermStats::empty()).is_ok());
    assert!(plan_query(&"a".repeat(200), V1, &TermStats::empty()).is_ok());
    // Interior spaces count: the check is before normalization.
    let q = format!("{}   {}", "a".repeat(99), "a".repeat(99));
    assert_eq!(
        plan_query(&q, V1, &TermStats::empty()),
        Err(AnalysisError::QueryTooLong { scalars: 201 })
    );
}

#[test]
fn empty_query_after_trim() {
    for q in [
        "",
        "   ",
        " \t\u{200B} ",
        "123 ௧௨ !@#",
        "\u{0BBF}\u{0BCD}",
        "é ü",
    ] {
        assert_eq!(
            plan_query(q, V1, &TermStats::empty()),
            Err(AnalysisError::EmptyQuery),
            "{q:?}"
        );
    }
}

#[test]
fn two_latin_letters_disable_fuzzy() {
    assert!(!plan("ab").fuzzy_enabled);
    assert!(plan("abc").fuzzy_enabled);
    // Tamil: fewer than 2 letters disables it; a conjunct is one letter.
    assert!(!plan("க").fuzzy_enabled);
    assert!(!plan("க்ஷே").fuzzy_enabled);
    assert!(plan("கத").fuzzy_enabled);
    // Mixed: 2 Latin and 1 Tamil letter.
    assert!(!plan("ab க").fuzzy_enabled);
}

#[test]
fn ten_token_latin_query_caps_at_eight() {
    let p = plan("kandam pazham oattam thaye murugane manam kulam nilam thozham vaanam");
    assert_eq!(p.tokens.len(), 10);
    assert_eq!(p.skeleton_variants.len(), 8);
    assert_eq!(p.skeleton_variants[0].kind, Literal);
    assert_eq!(p.skeleton_variants[0].cost, 0);
    let costs: Vec<u16> = p.skeleton_variants.iter().map(|v| v.cost).collect();
    assert!(costs.windows(2).all(|w| w[0] <= w[1]), "{costs:?}");
}

#[test]
fn spelling_work_cap_is_64_pops() {
    let stats = TermStats::empty();
    // 10 Latin tokens, each with at least one alternative: at least 2^10
    // states, so the enumeration stops at exactly 64 pops.
    let q = "kandam pazham oattam thaye murugane manam kulam nilam thozham vaanam";
    let (_, work) = plan_query_with_work(q, V1, &stats).unwrap();
    assert_eq!(work.spelling_pops, 64);
    // kandam 1, pazham 1, oattam 2 (um, o), thaye 1, murugane 1
    // alternatives: 2*2*3*2*2 = 48 states, all popped, under the cap.
    let q = "kandam pazham oattam thaye murugane";
    let (_, work) = plan_query_with_work(q, V1, &stats).unwrap();
    assert_eq!(work.spelling_pops, 48);
    // muthai has one alternative (ai$ → e$): 2 states.
    let (_, work) = plan_query_with_work("muthai", V1, &stats).unwrap();
    assert_eq!(work.spelling_pops, 2);
    // No alternatives at all: no enumeration.
    let (_, work) = plan_query_with_work("முருகன்", V1, &stats).unwrap();
    assert_eq!(work.spelling_pops, 0);
    let (_, work) = plan_query_with_work("tharu", V1, &stats).unwrap();
    assert_eq!(work.spelling_pops, 0);
}

#[test]
fn short_literal_skeleton_raises_threshold() {
    // C1: literal roman_skeleton shorter than 6 characters → 6500.
    assert_eq!(plan("thamizh").accept_threshold, 6500); // tamil
    assert_eq!(plan("பழனி").accept_threshold, 5000); // palani
    assert_eq!(plan("muthai tharu").accept_threshold, 5000);
}

// ---------------------------------------------------------------------------
// Tokens, adjacency, sandhi
// ---------------------------------------------------------------------------

#[test]
fn elision_variant_token_covers_both_sources() {
    let p = plan("அத்திக்கு இறை");
    let elision: Vec<&Variant> = p
        .skeleton_variants
        .iter()
        .filter(|v| v.kind == Elision)
        .collect();
    assert_eq!(elision.len(), 1);
    let tokens = &elision[0].tokens;
    assert_eq!(tokens.len(), 1);
    assert_eq!(tokens[0].text, "அத்திக்கிறை");
    assert_eq!(tokens[0].compact.as_deref(), Some("xattikkiRY"));
    assert_eq!(tokens[0].skeleton, "atikirai");
    assert_eq!(tokens[0].source_tokens, 0..2);
}

/// C8: variant token text is Tamil normalized. Joining `கு` and `எா` puts
/// U+0BC6 (from எ) before the stray U+0BBE, which must compose to `கொ` (C2)
/// before the keys are derived; C5 reads the composed letter as `ko`.
#[test]
fn elision_join_is_normalized_before_keys() {
    let p = plan("கு எா");
    let elision: Vec<&Variant> = p
        .skeleton_variants
        .iter()
        .filter(|v| v.kind == Elision)
        .collect();
    assert_eq!(elision.len(), 1);
    let t = &elision[0].tokens[0];
    assert_eq!(t.text, "கொ");
    assert_eq!(t.compact.as_deref(), Some("ko"));
    assert_eq!(t.skeleton, "ko");
    assert_eq!(t.source_tokens, 0..2);
}

#[test]
fn punctuation_breaks_adjacency() {
    let p = plan("அத்திக்கு, இறை");
    assert!(
        p.compact_patterns
            .iter()
            .chain(&p.skeleton_variants)
            .all(|v| v.kind == Literal)
    );
    assert_eq!(p.compact_patterns.len(), 1);
    assert_eq!(p.skeleton_variants.len(), 1);
}

#[test]
fn latin_is_lowercased() {
    let upper = plan("MUTHAI");
    let lower = plan("muthai");
    assert_eq!(upper.original, "MUTHAI");
    assert_eq!(upper.normalized, "MUTHAI");
    assert_eq!(upper.tokens, lower.tokens);
    assert_eq!(upper.tokens[0].text, "muthai");
    assert_eq!(upper.compact_patterns, lower.compact_patterns);
    assert_eq!(upper.skeleton_variants, lower.skeleton_variants);
    assert_eq!(upper.fragments, lower.fragments);
    assert_eq!(upper.scripts, lower.scripts);
    assert_eq!(upper.fuzzy_enabled, lower.fuzzy_enabled);
    assert_eq!(upper.accept_threshold, lower.accept_threshold);
}

#[test]
fn stray_mark_only_token_not_searchable() {
    let p = plan("\u{0BBF} muthai");
    assert_eq!(p.tokens.len(), 1);
    assert_eq!(p.tokens[0].text, "muthai");
    assert_eq!((p.tokens[0].start, p.tokens[0].end), (4, 10));
    // scripts lists every C4 token, searchable or not.
    assert_eq!(p.scripts, [Script::Tamil, Script::Latin]);
    assert_eq!(p.fragments.len(), 1);
    assert_eq!(p.fragments[0].token_index, 0);
}

#[test]
fn tamil_only_plan_has_literal() {
    let p = plan("முருகன் 12");
    assert!(p.tamil_only);
    assert_eq!(p.literal.as_deref(), Some("முருகன் 12"));
    assert_eq!(p.scripts, [Script::Tamil, Script::Digit]);
    let p = plan("muthai தரு");
    assert!(!p.tamil_only);
    assert_eq!(p.literal, None);
}

#[test]
fn fragments_carry_idf_and_ubiquity() {
    // C18 sample TermStats.
    let stats: TermStats =
        serde_json::from_str(r#"{"song_count": 5, "terms": [["பெருமாளே", 5], ["பள்ளி", 1]]}"#)
            .unwrap();
    let p = plan_query("பெருமாளே பல்லி முருகன் thaye", V1, &stats).unwrap();
    assert_eq!(p.stats_song_count, 5);
    let f: Vec<(usize, Option<&str>, &str, u16, bool)> = p
        .fragments
        .iter()
        .map(|f| {
            (
                f.token_index,
                f.compact.as_deref(),
                f.skeleton.as_str(),
                f.idf_bp,
                f.ubiquitous,
            )
        })
        .collect();
    assert_eq!(
        f,
        [
            // df 5 of 5: 10000 * 0 / 5 = 0, and 25 > 5.
            (0, Some("perumALE"), "perumale", 0, true),
            // பல்லி shares skeleton `pali` with பள்ளி (df 1): 10000 * 4 / 5,
            // and 5 * 1 > 5 is false.
            (1, Some("palli"), "pali", 8000, false),
            (2, Some("murukaQ"), "murukan", 10000, false),
            (3, None, "taye", 10000, false),
        ]
    );
}

// ---------------------------------------------------------------------------
// Determinism and wire format (C18)
// ---------------------------------------------------------------------------

#[test]
fn plan_is_deterministic() {
    for q in [
        "kandam pazham oattam thaye murugane manam kulam nilam thozham vaanam",
        "கெ\u{200D}ாடு-தரு அத்திக்கு...இறை",
        "muthai தரு",
    ] {
        let a = serde_json::to_string(&plan(q)).unwrap();
        let b = serde_json::to_string(&plan(q)).unwrap();
        assert_eq!(a, b);
    }
}

const C18_PLAN: &str = r#"
{"rules_version": 1, "original": "muthai tharu pathi", "normalized": "muthai tharu pathi", "scripts": ["latin"],
 "tokens": [{"text": "muthai", "script": "latin", "span": {"start": 0, "end": 6, "unit": "byte"}},
            {"text": "tharu", "script": "latin", "span": {"start": 7, "end": 12, "unit": "byte"}},
            {"text": "pathi", "script": "latin", "span": {"start": 13, "end": 18, "unit": "byte"}}],
 "tamil_only": false, "literal": null, "compact_patterns": [],
 "skeleton_variants": [
   {"text": "mutaitarupati", "cost": 0, "kind": "literal", "tokens": [
     {"text": "muthai", "compact": null, "skeleton": "mutai", "source_tokens": {"start": 0, "end": 1}},
     {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
     {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]},
   {"text": "mutetarupati", "cost": 300, "kind": "spelling", "tokens": [
     {"text": "muthe", "compact": null, "skeleton": "mute", "source_tokens": {"start": 0, "end": 1}},
     {"text": "tharu", "compact": null, "skeleton": "taru", "source_tokens": {"start": 1, "end": 2}},
     {"text": "pathi", "compact": null, "skeleton": "pati", "source_tokens": {"start": 2, "end": 3}}]}],
 "fragments": [{"token_index": 0, "compact": null, "skeleton": "mutai", "idf_bp": 10000, "ubiquitous": false},
               {"token_index": 1, "compact": null, "skeleton": "taru", "idf_bp": 10000, "ubiquitous": false},
               {"token_index": 2, "compact": null, "skeleton": "pati", "idf_bp": 10000, "ubiquitous": false}],
 "stats_song_count": 0, "fuzzy_enabled": true, "accept_threshold": 5000}
"#;

#[test]
fn c18_plan_example_exact() {
    let want: serde_json::Value = serde_json::from_str(C18_PLAN).unwrap();
    let got = serde_json::to_value(plan("muthai tharu pathi")).unwrap();
    assert_eq!(got, want);
}

/// General conventions: `None` is `null` and the field is always present.
#[test]
fn plan_option_fields_must_be_present() {
    let base: serde_json::Value = serde_json::from_str(C18_PLAN).unwrap();
    let mut v = base.clone();
    v.as_object_mut().unwrap().remove("literal").unwrap();
    assert!(serde_json::from_value::<QueryPlan>(v).is_err(), "literal");
    let mut v = base.clone();
    v["skeleton_variants"][0]["tokens"][0]
        .as_object_mut()
        .unwrap()
        .remove("compact")
        .unwrap();
    assert!(
        serde_json::from_value::<QueryPlan>(v).is_err(),
        "variant token compact"
    );
    let mut v = base;
    v["fragments"][0]
        .as_object_mut()
        .unwrap()
        .remove("compact")
        .unwrap();
    assert!(
        serde_json::from_value::<QueryPlan>(v).is_err(),
        "fragment compact"
    );
}

#[test]
fn c18_plan_example_round_trips() {
    let parsed: QueryPlan = serde_json::from_str(C18_PLAN).unwrap();
    assert_eq!(parsed, plan("muthai tharu pathi"));
    // Unknown fields are rejected.
    let mut v: serde_json::Value = serde_json::from_str(C18_PLAN).unwrap();
    v["extra"] = serde_json::json!(1);
    assert!(serde_json::from_value::<QueryPlan>(v).is_err());
}

// ---------------------------------------------------------------------------
// Rules bundle (C13)
// ---------------------------------------------------------------------------

#[test]
fn bundle_sha256_is_the_embedded_file_hash() {
    assert_eq!(
        BUNDLE_SHA256, "173a30b6ec4ec96ce04b687145e9b0869fa7329a21a9934552dd0f3b7b1da788",
        "bundle.toml changed: rules version 1 is frozen"
    );
}

#[test]
fn bundle_matches_contract() {
    let b = tamil_search::BUNDLE;
    assert_eq!(b.version, 1);
    assert_eq!(b.profile, "literature");
    assert_eq!(b.unicode_version, tamil_core::UNICODE_VERSION);
    assert_eq!(b.accept_threshold, 5000);
    assert_eq!(b.short_query_threshold, 6500);
    let pairs: Vec<(&str, &str, u16)> = b
        .spelling_pairs
        .iter()
        .map(|p| (p.from, p.to, p.cost))
        .collect();
    assert_eq!(
        pairs,
        [("am$", "um$", 200), ("e$", "ai$", 300), ("o", "oa", 400)]
    );
    assert!(tamil_search::BUNDLE_TOML.contains("[spelling]"));
}

// ---------------------------------------------------------------------------
// No panics (C12)
// ---------------------------------------------------------------------------

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    #[test]
    fn never_panics_and_respects_caps(s in "\\PC{0,60}") {
        if let Ok(p) = plan_query(&s, V1, &TermStats::empty()) {
            prop_assert!(p.compact_patterns.len() <= 8);
            prop_assert!(p.skeleton_variants.len() <= 8);
            prop_assert!(!p.tokens.is_empty());
            prop_assert_eq!(p.fragments.len(), p.tokens.len());
            prop_assert!(p.compact_patterns.iter().all(|v| !v.text.is_empty()));
            prop_assert!(p.skeleton_variants.iter().all(|v| !v.text.is_empty()));
        }
    }

    #[test]
    fn never_panics_on_tamil_latin_mix(
        s in "[ கசதபஅஇஉஎஒாிுெொ்ஷஸ்ரீ\u{0BD7}\u{200D},.aeioumtkp-]{0,80}"
    ) {
        let _ = plan_query(&s, V1, &TermStats::empty());
    }
}

#[test]
fn alternative_romanizations_for_single_word_lookups() {
    for (q, expected) in [
        ("nyaanam", "nsanam"),
        ("kaatru", "katru"),
        ("kaarru", "katru"),
        ("yeruvar", "eruvar"),
    ] {
        assert!(plan(q).skeleton_variants.iter().any(|v| v.text == expected));
    }
    assert!(plan("yenyorrooe").skeleton_variants.len() <= 4);
    assert_eq!(plan("yem").skeleton_variants.len(), 1);
}

#[test]
fn repeated_retroflex_spelling_is_bounded_across_tokens() {
    let p = plan("erraa varraa");
    assert!(p.skeleton_variants.iter().any(|v| v.text == "etravatra"));
    assert!(p.skeleton_variants.len() <= 8);
}
