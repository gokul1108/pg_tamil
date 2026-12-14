//! Reads the rules bundle (C13), checks its shape, and generates
//! `$OUT_DIR/bundle.rs` with `BUNDLE_SHA256` and the bundle's values.
//!
//! A malformed bundle fails the build, so the library never parses TOML at
//! run time and cannot fail on it.

use std::fmt::Write as _;
use std::path::PathBuf;
use std::{env, fs};

use sha2::{Digest, Sha256};
use toml::{Table, Value};

const BUNDLE: &str = "../../resources/rules/v1/bundle.toml";

fn fail(msg: &str) -> ! {
    panic!("{BUNDLE}: {msg}")
}

fn table<'a>(t: &'a Table, key: &str) -> &'a Table {
    match t.get(key) {
        Some(Value::Table(v)) => v,
        _ => fail(&format!("[{key}] must be a table")),
    }
}

fn string<'a>(t: &'a Table, key: &str) -> &'a str {
    match t.get(key) {
        Some(Value::String(v)) => v,
        _ => fail(&format!("{key} must be a string")),
    }
}

fn int(v: Option<&Value>, what: &str, max: i64) -> i64 {
    match v {
        Some(Value::Integer(n)) if (0..=max).contains(n) => *n,
        _ => fail(&format!("{what} must be an integer in 0..={max}")),
    }
}

/// Only the keys C13 lists, so a typo cannot be silently ignored.
fn only_keys(t: &Table, what: &str, keys: &[&str]) {
    for k in t.keys() {
        if !keys.contains(&k.as_str()) {
            fail(&format!("unknown key {k:?} in {what}"));
        }
    }
    for k in keys {
        if !t.contains_key(*k) {
            fail(&format!("missing key {k:?} in {what}"));
        }
    }
}

/// A spelling pattern: lowercase ASCII letters, optionally ending in `$`.
fn pattern(v: &Value) -> &str {
    match v {
        Value::String(s)
            if !s.trim_end_matches('$').is_empty()
                && s.trim_end_matches('$')
                    .bytes()
                    .all(|b| b.is_ascii_lowercase())
                && s.matches('$').count() <= 1 =>
        {
            s
        }
        _ => fail("a spelling pattern must be lowercase ASCII letters with an optional final $"),
    }
}

fn main() {
    let manifest = env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| fail("no CARGO_MANIFEST_DIR"));
    let path = PathBuf::from(manifest).join(BUNDLE);
    println!("cargo:rerun-if-changed={}", path.display());
    println!("cargo:rerun-if-changed=build.rs");

    let bytes = fs::read(&path).unwrap_or_else(|e| fail(&format!("cannot read: {e}")));
    let text = std::str::from_utf8(&bytes).unwrap_or_else(|_| fail("not UTF-8"));
    let root: Table = text
        .parse()
        .unwrap_or_else(|e| fail(&format!("invalid TOML: {e}")));

    only_keys(
        &root,
        "the bundle",
        &[
            "version",
            "profile",
            "unicode_version",
            "spelling",
            "limits",
        ],
    );
    let version = int(root.get("version"), "version", i64::from(u32::MAX));
    if version != 1 {
        fail("version must be 1");
    }
    let profile = string(&root, "profile");
    let unicode_version = string(&root, "unicode_version");

    let spelling = table(&root, "spelling");
    only_keys(spelling, "[spelling]", &["pairs"]);
    let Some(Value::Array(pairs)) = spelling.get("pairs") else {
        fail("[spelling] pairs must be an array");
    };
    let mut pair_src = String::new();
    for p in pairs {
        let Value::Array(p) = p else {
            fail("a spelling pair must be an array");
        };
        let [from, to, cost] = p.as_slice() else {
            fail("a spelling pair must be [from, to, cost]");
        };
        let (from, to) = (pattern(from), pattern(to));
        if from.ends_with('$') != to.ends_with('$') {
            fail("both patterns of a pair must be anchored, or neither");
        }
        if from == to {
            fail("a spelling pair must change the token");
        }
        let cost = int(Some(cost), "a spelling cost", i64::from(u16::MAX));
        let _ = writeln!(
            pair_src,
            "    SpellingPair {{ from: {from:?}, to: {to:?}, cost: {cost} }},"
        );
    }

    let limits = table(&root, "limits");
    only_keys(
        limits,
        "[limits]",
        &["accept_threshold", "short_query_threshold"],
    );
    let accept = int(limits.get("accept_threshold"), "accept_threshold", 10_000);
    let short = int(
        limits.get("short_query_threshold"),
        "short_query_threshold",
        10_000,
    );

    let sha: String = Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();

    let src = format!(
        "/// Lowercase hex SHA-256 of the exact bytes of `resources/rules/v1/bundle.toml`\n\
         /// (C13), computed at build time.\n\
         pub const BUNDLE_SHA256: &str = {sha:?};\n\
         \n\
         /// The parsed rules bundle (C13), checked at build time.\n\
         pub const BUNDLE: Bundle = Bundle {{\n\
         \x20   version: {version},\n\
         \x20   profile: {profile:?},\n\
         \x20   unicode_version: {unicode_version:?},\n\
         \x20   spelling_pairs: &[\n{pair_src}    ],\n\
         \x20   accept_threshold: {accept},\n\
         \x20   short_query_threshold: {short},\n\
         }};\n"
    );
    let out = PathBuf::from(env::var("OUT_DIR").unwrap_or_else(|_| fail("no OUT_DIR")));
    fs::write(out.join("bundle.rs"), src).unwrap_or_else(|e| fail(&format!("cannot write: {e}")));
}
