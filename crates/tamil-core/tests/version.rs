use tamil_core::{AnalysisError, RulesVersion, Script};

#[test]
fn rules_version_one_exists() {
    assert_eq!(u32::from(RulesVersion::try_from(1).unwrap()), 1);
}

#[test]
fn rules_version_two_is_unknown() {
    assert_eq!(
        RulesVersion::try_from(2),
        Err(AnalysisError::UnknownRulesVersion { version: 2 })
    );
}

#[test]
fn script_serializes_snake_case() {
    assert_eq!(
        serde_json::to_string(&Script::TamilDigit).unwrap(),
        "\"tamil_digit\""
    );
}

#[test]
fn errors_serialize_to_c12_wire_shape() {
    let cases = [
        (AnalysisError::EmptyQuery, r#"{"code":"EmptyQuery"}"#),
        (
            AnalysisError::QueryTooLong { scalars: 201 },
            r#"{"code":"QueryTooLong","scalars":201}"#,
        ),
        (
            AnalysisError::InputTooLarge { bytes: 4097 },
            r#"{"code":"InputTooLarge","bytes":4097}"#,
        ),
        (
            AnalysisError::UnknownRulesVersion { version: 2 },
            r#"{"code":"UnknownRulesVersion","version":2}"#,
        ),
        (AnalysisError::StatsInvalid, r#"{"code":"StatsInvalid"}"#),
    ];
    for (err, want) in cases {
        assert_eq!(serde_json::to_string(&err).unwrap(), want);
    }
}
