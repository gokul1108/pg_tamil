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
