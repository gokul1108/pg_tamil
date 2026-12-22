//! The `pgrx` adapter (T6.3): the same cases through the SQL functions.
//!
//! It reads only what a SQL client sees. Spans arrive as bytes or 1-based
//! characters and are converted to UTF-16 here, from the JSON and rows alone,
//! so a fault in the extension cannot hide behind shared types. A raised error becomes
//! the C12 envelope again from its `DETAIL`.

use postgres::config::Host;
use postgres::error::SqlState;
use postgres::{Client, Config, NoTls, Row};
use serde_json::{Map, Value, json};

use crate::{input, str_field, utf16_span};

/// Runs one fixture case over the connection. Returns boundary JSON.
pub type CaseFn = fn(&mut Client, &Value) -> Result<Value, String>;

/// Connects to the server in `url`, which must be local because the
/// connection is not encrypted, and makes sure the extension is there.
/// Errors never include the URL.
pub fn connect(url: &str) -> Result<Client, String> {
    let config: Config = url
        .parse()
        .map_err(|_| "PG_TAMIL_PGRX_URL is not a valid connection URL".to_owned())?;
    let local = |h: &Host| match h {
        Host::Tcp(name) => matches!(name.as_str(), "localhost" | "127.0.0.1" | "::1"),
        Host::Unix(_) => true,
    };
    if config.get_hosts().is_empty()
        || !config.get_hosts().iter().all(local)
        || !config
            .get_hostaddrs()
            .iter()
            .all(std::net::IpAddr::is_loopback)
    {
        return Err("PG_TAMIL_PGRX_URL must name a local server".to_owned());
    }
    let mut client = config.connect(NoTls).map_err(|e| message(&e))?;
    client
        .batch_execute("CREATE EXTENSION IF NOT EXISTS pg_tamil")
        .map_err(|e| message(&e))?;
    Ok(client)
}

fn message(e: &postgres::Error) -> String {
    e.as_db_error()
        .map_or_else(|| e.to_string(), |db| db.message().to_owned())
}

/// The C12 envelope of a statement: its rows, or the error it raised.
fn envelope(
    result: Result<Vec<Row>, postgres::Error>,
    value: impl FnOnce(&[Row]) -> Result<Value, String>,
) -> Result<Value, String> {
    let e = match result {
        Ok(rows) => return Ok(json!({"ok": true, "value": value(&rows)?})),
        Err(e) => e,
    };
    let Some(db) = e.as_db_error() else {
        return Err(e.to_string());
    };
    if *db.code() != SqlState::INVALID_PARAMETER_VALUE {
        return Err(format!("SQLSTATE {}: {}", db.code().code(), db.message()));
    }
    let detail = db.detail().ok_or("the error has no DETAIL")?;
    let error = canonical_detail(detail)?;
    let code = error["code"].as_str().ok_or("DETAIL has no code")?;
    if !db.message().starts_with(&format!("{code}: ")) {
        return Err(format!(
            "message does not start with {code}: {}",
            db.message()
        ));
    }
    Ok(json!({"ok": false, "error": error}))
}

/// The error object in DETAIL, which must be canonical JSON as SQL sees it.
/// The output files are canonical whatever the extension sends.
fn canonical_detail(detail: &str) -> Result<Value, String> {
    let error: Value = serde_json::from_str(detail).map_err(|e| format!("DETAIL: {e}"))?;
    let mut written = String::new();
    crate::canonical(&error, &mut written)?;
    if written != detail {
        return Err(format!("DETAIL is not canonical JSON: {detail}"));
    }
    Ok(error)
}

fn only(rows: &[Row]) -> Result<&Row, String> {
    match rows {
        [row] => Ok(row),
        _ => Err(format!("expected one row, got {}", rows.len())),
    }
}

/// The single `jsonb` result, which the statement casts to `text`.
fn json_cell(rows: &[Row]) -> Result<Value, String> {
    let text: String = only(rows)?.try_get(0).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

/// UTF-16 offset of a 1-based character position.
fn char_to_utf16(text: &str, position: i32) -> Result<usize, String> {
    let before = usize::try_from(position - 1).map_err(|_| "position below 1".to_owned())?;
    let mut chars = text.chars();
    let units = chars.by_ref().take(before).map(char::len_utf16).sum();
    if before > text.chars().count() {
        return Err(format!("position {position} is past the end"));
    }
    Ok(units)
}

/// Replaces a native byte span with the same span in UTF-16.
fn byte_span_to_utf16(span: &mut Value, text: &str) -> Result<(), String> {
    let offset = |name: &str| {
        span[name]
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|&n| text.is_char_boundary(n))
            .ok_or_else(|| format!("bad span {span}"))
    };
    if span["unit"] != "byte" {
        return Err(format!("expected a byte span, got {span}"));
    }
    *span = utf16_span(text, offset("start")?, offset("end")?);
    Ok(())
}

pub fn normalize_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let rows = db.query("SELECT tamil_normalize($1, 1)", &[&input(c)?]);
    envelope(rows, |rows| {
        only(rows)?
            .try_get::<_, String>(0)
            .map(Value::from)
            .map_err(|e| e.to_string())
    })
}

pub fn letters_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let rows = db.query("SELECT tamil_letters($1)", &[&input(c)?]);
    envelope(rows, |rows| {
        only(rows)?
            .try_get::<_, Vec<String>>(0)
            .map(Value::from)
            .map_err(|e| e.to_string())
    })
}

pub fn tokens_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let original = input(c)?;
    let rows = db.query(
        "SELECT token, script, start_char, end_char FROM tamil_tokenize($1, 1)",
        &[&original],
    );
    envelope(rows, |rows| {
        rows.iter()
            .map(|r| {
                let mut token = Map::new();
                token.insert("text".to_owned(), r.get::<_, String>(0).into());
                token.insert("script".to_owned(), r.get::<_, String>(1).into());
                token.insert(
                    "span".to_owned(),
                    json!({
                        "start": char_to_utf16(original, r.get(2))?,
                        "end": char_to_utf16(original, r.get(3))?,
                        "unit": "utf16",
                    }),
                );
                Ok(Value::Object(token))
            })
            .collect::<Result<Vec<_>, String>>()
            .map(Value::Array)
    })
}

pub fn keys_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let rows = db.query(
        "SELECT tamil_search_keys($1, 'literature', 1)::text",
        &[&str_field(c, "line")?],
    );
    envelope(rows, json_cell)
}

pub fn queries_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let query = str_field(c, "query")?;
    let rows = db.query(
        "SELECT tamil_plan_query($1, 1, $2::text::jsonb)::text",
        &[&query, &c["stats"].to_string()],
    );
    envelope(rows, |rows| {
        let mut plan = json_cell(rows)?;
        for token in plan["tokens"].as_array_mut().ok_or("plan has no tokens")? {
            byte_span_to_utf16(&mut token["span"], query)?;
        }
        Ok(plan)
    })
}

pub fn ranking_case(db: &mut Client, c: &Value) -> Result<Value, String> {
    let rows = db.query(
        "SELECT tamil_rank($1::text::jsonb, $2::text::jsonb)::text",
        &[&c["plan"].to_string(), &c["candidates"].to_string()],
    );
    let candidates = c["candidates"].as_array().ok_or("case has no candidates")?;
    envelope(rows, |rows| {
        let mut ranking = json_cell(rows)?;
        for list in ["results", "suggestions"] {
            for line in ranking[list].as_array_mut().ok_or("ranking has no lines")? {
                let text = source(candidates, &line["line_id"])?;
                for span in line["spans"].as_array_mut().ok_or("line has no spans")? {
                    byte_span_to_utf16(span, text)?;
                }
            }
        }
        Ok(ranking)
    })
}

/// The text a ranked line's spans index. SQL callers find it by line ID, so
/// a fixture that gives one line two texts cannot be converted.
fn source<'a>(candidates: &'a [Value], line_id: &Value) -> Result<&'a str, String> {
    let mut texts = candidates
        .iter()
        .filter(|c| c["line_id"] == *line_id)
        .filter_map(|c| c["original_text"].as_str());
    let first = texts.next().ok_or("ranked line has no candidate")?;
    if texts.any(|t| t != first) {
        return Err(format!("line {line_id} has two texts"));
    }
    Ok(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_servers_are_accepted() {
        for url in [
            "postgres://u:secret@db.example.com/x",
            "postgres://u:secret@localhost,db.example.com/x",
            "host=localhost hostaddr=192.0.2.1 user=u password=secret",
            "user=u password=secret",
            "not a url",
        ] {
            let Err(e) = connect(url) else {
                panic!("{url} was accepted")
            };
            assert!(!e.contains("secret") && !e.contains("example.com"), "{e}");
        }
    }

    #[test]
    fn detail_must_be_canonical() {
        assert!(canonical_detail(r#"{"bytes":4097,"code":"InputTooLarge"}"#).is_ok());
        assert!(canonical_detail(r#"{"code":"InputTooLarge","bytes":4097}"#).is_err());
        assert!(canonical_detail(r#"{"bytes": 4097, "code": "InputTooLarge"}"#).is_err());
    }

    #[test]
    fn positions_convert_to_utf16() {
        // U+1F600 is one character and two UTF-16 units.
        assert_eq!(char_to_utf16("a\u{1F600}b", 3), Ok(3));
        assert_eq!(char_to_utf16("a\u{1F600}b", 4), Ok(4));
        assert!(char_to_utf16("ab", 4).is_err());
        assert!(char_to_utf16("ab", 0).is_err());
        let mut span = json!({"start": 1, "end": 5, "unit": "byte"});
        byte_span_to_utf16(&mut span, "a\u{1F600}b").unwrap();
        assert_eq!(span, json!({"start": 1, "end": 3, "unit": "utf16"}));
        assert!(
            byte_span_to_utf16(
                &mut json!({"start": 2, "end": 5, "unit": "byte"}),
                "a\u{1F600}b"
            )
            .is_err()
        );
    }

    #[test]
    fn a_line_with_two_texts_has_no_source() {
        let c = [
            json!({"line_id": 1, "original_text": "a"}),
            json!({"line_id": 1, "original_text": "b"}),
        ];
        assert!(source(&c, &json!(1)).is_err());
        assert_eq!(source(&c[..1], &json!(1)), Ok("a"));
        assert!(source(&c, &json!(2)).is_err());
    }
}
