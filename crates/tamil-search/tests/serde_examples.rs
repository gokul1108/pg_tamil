//! C18 wire format examples for the C10 types (native JSON).
//!
//! The examples are copied from `specs/contracts.md` C18. Each must survive a
//! round trip through the Rust type byte for byte, compared in canonical JSON
//! (keys sorted by code point, no insignificant whitespace, integers only).

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tamil_search::{
    AliasHit, AliasMatch, Branch, ByteSpan, Candidate, Evidence, MatchKind, RankStatus, Ranking,
    Tier, Verified,
};

const C18_CANDIDATE_C: &str = r#"
{"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
 "original_text": "முத்தைத்தரு பத்தித் திருநகை",
 "keys": {"normalized": "முத்தைத்தரு பத்தித் திருநகை", "compact_ascii": "muttYttarupattittirunakY",
          "roman_key": "muththaiththaru paththith thirunagai", "roman_skeleton": "mutaitarupatitirunakai"},
 "branch": "c", "skeleton_distance_bp": 714, "variant_index": 0, "alias": null}
"#;

const C18_RANKING: &str = r#"
{"status": "ok",
 "results": [{"line_id": 6001, "song_id": 6, "song_number": "6", "line_no": 1, "source_revision": 1,
              "tier": "approximate", "match_kind": "transliteration", "score": 6873,
              "spans": [{"start": 0, "end": 55, "unit": "byte"}],
              "evidence": ["ordered_terms", "roman_skeleton", "token_coverage"]}],
 "songs": [{"song_id": 6, "song_number": "6", "score": 6873, "match_kind": "transliteration",
            "supporting_line_ids": [6001], "supporting_line_nos": [1]}],
 "suggestions": []}
"#;

/// The C18 Branch E form: the Branch C candidate with the four fields the
/// contract names replaced.
fn c18_candidate_e() -> String {
    let mut v: Value = serde_json::from_str(C18_CANDIDATE_C).unwrap();
    v["branch"] = Value::from("e");
    v["skeleton_distance_bp"] = Value::Null;
    v["variant_index"] = Value::Null;
    v["alias"] = serde_json::from_str(
        r#"{"alias_id": 9, "span": {"start": 0, "end": 33, "unit": "byte"}, "matched_by": "skeleton"}"#,
    )
    .unwrap();
    v.to_string()
}

/// Canonical JSON (contracts, General conventions).
fn canonical(v: &Value) -> String {
    match v {
        Value::Null | Value::Bool(_) | Value::String(_) => v.to_string(),
        Value::Number(n) => {
            assert!(n.is_i64() || n.is_u64(), "no floats in canonical JSON: {n}");
            n.to_string()
        }
        Value::Array(items) => {
            let inner: Vec<String> = items.iter().map(canonical).collect();
            format!("[{}]", inner.join(","))
        }
        Value::Object(m) => {
            let mut keys: Vec<&String> = m.keys().collect();
            keys.sort(); // UTF-8 byte order is code point order.
            let inner: Vec<String> = keys
                .into_iter()
                .map(|k| format!("{}:{}", Value::from(k.as_str()), canonical(&m[k])))
                .collect();
            format!("{{{}}}", inner.join(","))
        }
    }
}

fn round_trip<T: Serialize + DeserializeOwned>(example: &str) -> T {
    let want = canonical(&serde_json::from_str(example).unwrap());
    let parsed: T = serde_json::from_str(example).unwrap();
    let got = canonical(&serde_json::to_value(&parsed).unwrap());
    assert_eq!(got, want);
    parsed
}

#[test]
fn c18_candidate_branch_c_round_trips() {
    let c: Candidate = round_trip(C18_CANDIDATE_C);
    assert_eq!(c.line_id, 6001);
    assert_eq!(c.branch, Branch::C);
    assert_eq!(c.skeleton_distance_bp, Some(714));
    assert_eq!(c.variant_index, Some(0));
    assert_eq!(c.alias, None);
    assert_eq!(c.keys.compact_ascii, "muttYttarupattittirunakY");
}

#[test]
fn c18_candidate_branch_e_round_trips() {
    let c: Candidate = round_trip(&c18_candidate_e());
    assert_eq!(c.branch, Branch::E);
    assert_eq!(c.skeleton_distance_bp, None);
    assert_eq!(
        c.alias,
        Some(AliasHit {
            alias_id: 9,
            span: ByteSpan { start: 0, end: 33 },
            matched_by: AliasMatch::Skeleton,
        })
    );
}

#[test]
fn c18_ranking_round_trips() {
    let r: Ranking = round_trip(C18_RANKING);
    assert_eq!(r.status, RankStatus::Ok);
    assert_eq!(r.results.len(), 1);
    let line = &r.results[0];
    assert_eq!(line.tier, Tier::Approximate);
    assert_eq!(line.match_kind, MatchKind::Transliteration);
    assert_eq!(line.score, 6873);
    assert_eq!(line.spans, [ByteSpan { start: 0, end: 55 }]);
    assert_eq!(
        line.evidence,
        [
            Evidence::OrderedTerms,
            Evidence::RomanSkeleton,
            Evidence::TokenCoverage
        ]
    );
    assert_eq!(r.songs[0].supporting_line_ids, [6001]);
    assert_eq!(r.songs[0].supporting_line_nos, [1]);
    assert!(r.suggestions.is_empty());
}

#[test]
fn unknown_fields_are_rejected() {
    for (example, name) in [(C18_CANDIDATE_C, "candidate"), (C18_RANKING, "ranking")] {
        let mut v: Value = serde_json::from_str(example).unwrap();
        v["extra"] = Value::from(1);
        let s = v.to_string();
        let err = match name {
            "candidate" => serde_json::from_str::<Candidate>(&s).is_err(),
            _ => serde_json::from_str::<Ranking>(&s).is_err(),
        };
        assert!(err, "{name} accepted an unknown field");
    }
    assert!(
        serde_json::from_str::<ByteSpan>(r#"{"start":0,"end":1,"unit":"byte","x":1}"#).is_err()
    );
}

#[test]
fn native_span_needs_byte_unit() {
    assert_eq!(
        serde_json::from_str::<ByteSpan>(r#"{"start":0,"end":3,"unit":"byte"}"#).unwrap(),
        ByteSpan { start: 0, end: 3 }
    );
    for bad in [
        r#"{"start":0,"end":3,"unit":"utf16"}"#,
        r#"{"start":0,"end":3}"#,
        r#"{"start":0,"unit":"byte"}"#,
        r#"[0,3,"byte"]"#,
    ] {
        assert!(serde_json::from_str::<ByteSpan>(bad).is_err(), "{bad}");
    }
}

/// C12: alias spans are never rejected on input; C10 ignores invalid ones.
#[test]
fn reversed_byte_span_is_accepted_on_input() {
    let s: ByteSpan = serde_json::from_str(r#"{"start":5,"end":2,"unit":"byte"}"#).unwrap();
    assert_eq!(s, ByteSpan { start: 5, end: 2 });
}

#[test]
fn enum_wire_names() {
    let names = |v: Value| v.to_string();
    assert_eq!(
        names(
            serde_json::to_value([Branch::A, Branch::B, Branch::C, Branch::D, Branch::E]).unwrap()
        ),
        r#"["a","b","c","d","e"]"#
    );
    assert_eq!(
        names(serde_json::to_value([AliasMatch::Compact, AliasMatch::Skeleton]).unwrap()),
        r#"["compact","skeleton"]"#
    );
    assert_eq!(
        names(
            serde_json::to_value([
                Tier::ExactOriginal,
                Tier::ExactNormalized,
                Tier::Compact,
                Tier::SandhiRule,
                Tier::Alias,
                Tier::Approximate
            ])
            .unwrap()
        ),
        r#"["exact_original","exact_normalized","compact","sandhi_rule","alias","approximate"]"#
    );
    assert_eq!(
        names(
            serde_json::to_value([
                Evidence::LiteralSubstring,
                Evidence::CompactSubstring,
                Evidence::GeminationVariant,
                Evidence::ElisionVariant,
                Evidence::ApprovedAlias,
                Evidence::OrderedTerms,
                Evidence::RomanSkeleton,
                Evidence::TokenCoverage,
                Evidence::RareTerm
            ])
            .unwrap()
        ),
        r#"["literal_substring","compact_substring","gemination_variant","elision_variant","approved_alias","ordered_terms","roman_skeleton","token_coverage","rare_term"]"#
    );
    assert_eq!(
        names(
            serde_json::to_value([
                MatchKind::Literal,
                MatchKind::Compact,
                MatchKind::Sandhi,
                MatchKind::Alias,
                MatchKind::Transliteration,
                MatchKind::CrossLine
            ])
            .unwrap()
        ),
        r#"["literal","compact","sandhi","alias","transliteration","cross_line"]"#
    );
    assert_eq!(
        names(serde_json::to_value([RankStatus::Ok, RankStatus::NoConfidentMatch]).unwrap()),
        r#"["ok","no_confident_match"]"#
    );
}

/// Tier order and Evidence order are the declaration order (C10).
#[test]
fn tier_and_evidence_order_is_declaration_order() {
    assert!(Tier::ExactOriginal < Tier::ExactNormalized);
    assert!(Tier::SandhiRule < Tier::Alias && Tier::Alias < Tier::Approximate);
    assert!(Evidence::LiteralSubstring < Evidence::RareTerm);
}

#[test]
fn verified_round_trips() {
    let example = r#"{"tier":"sandhi_rule","spans":[{"start":0,"end":33,"unit":"byte"}],"evidence":["elision_variant"]}"#;
    let v: Verified = round_trip(example);
    assert_eq!(v.tier, Tier::SandhiRule);
}

/// General conventions: `Option::None` is `null` and the field is always
/// present, so omitting a `None` field is an error, not `None`.
#[test]
fn candidate_option_fields_must_be_present() {
    for field in ["skeleton_distance_bp", "variant_index", "alias"] {
        let mut v: Value = serde_json::from_str(C18_CANDIDATE_C).unwrap();
        v.as_object_mut().unwrap().remove(field).expect(field);
        assert!(
            serde_json::from_value::<Candidate>(v).is_err(),
            "omitted {field} must be rejected"
        );
    }
}
