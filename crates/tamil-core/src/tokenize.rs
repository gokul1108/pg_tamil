//! Tokens with spans into the original input (C4).

use core::fmt;
use core::marker::PhantomData;
use core::ops::Range;

use serde::de::{self, Deserialize, Deserializer};
use serde::ser::{Serialize, SerializeStruct, Serializer};

use crate::letters::units;
use crate::{Normalized, RulesVersion, Script, normalize};

/// A maximal run of one token script (C4).
///
/// `text` is normalized (Latin is not lowercased). `start` and `end` are
/// bytes into the original input: `to_original_range` (C2) of the token's
/// normalized range, so neighbouring tokens may overlap when they share
/// provenance.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub text: String,
    pub script: Script,
    pub start: usize,
    pub end: usize,
}

/// Native JSON: `{"text", "script", "span": {"start", "end", "unit": "byte"}}`.
impl Serialize for Token {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        struct ByteSpan(usize, usize);
        impl Serialize for ByteSpan {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                let mut s = serializer.serialize_struct("Span", 3)?;
                s.serialize_field("start", &self.0)?;
                s.serialize_field("end", &self.1)?;
                s.serialize_field("unit", "byte")?;
                s.end()
            }
        }
        let mut s = serializer.serialize_struct("Token", 3)?;
        s.serialize_field("text", &self.text)?;
        s.serialize_field("script", &self.script)?;
        s.serialize_field("span", &ByteSpan(self.start, self.end))?;
        s.end()
    }
}

/// Accepts only a map (a JSON object), never the sequence form that derived
/// struct deserialization also allows.
struct MapOnly<T>(T);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for MapOnly<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct MapVisitor<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> de::Visitor<'de> for MapVisitor<T> {
            type Value = T;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: de::MapAccess<'de>>(self, map: A) -> Result<T, A::Error> {
                T::deserialize(de::value::MapAccessDeserializer::new(map))
            }
        }
        deserializer
            .deserialize_map(MapVisitor(PhantomData))
            .map(MapOnly)
    }
}

/// Reads the native JSON written by `Serialize` (C4) and nothing looser:
/// the token and its span must be objects, `script` and `unit` must be
/// strings, `unit` must be `"byte"`, and unknown fields and reversed spans
/// are rejected.
impl<'de> Deserialize<'de> for Token {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct WireSpan {
            start: usize,
            end: usize,
            unit: String,
        }
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct WireToken {
            text: String,
            script: String,
            span: MapOnly<WireSpan>,
        }
        let MapOnly(w) = MapOnly::<WireToken>::deserialize(deserializer)?;
        let MapOnly(span) = w.span;
        if span.unit != "byte" {
            return Err(de::Error::invalid_value(
                de::Unexpected::Str(&span.unit),
                &"\"byte\"",
            ));
        }
        if span.end < span.start {
            return Err(de::Error::custom("token span end precedes start"));
        }
        let script = Script::deserialize(de::value::StrDeserializer::<D::Error>::new(&w.script))?;
        Ok(Token {
            text: w.text,
            script,
            start: span.start,
            end: span.end,
        })
    }
}

/// Space and Punct only separate tokens (C4).
fn is_token_script(script: Script) -> bool {
    !matches!(script, Script::Space | Script::Punct)
}

/// Tokenize already-normalized text. Each token comes with its byte range in
/// the normalized text; its `start`/`end` point into the original input.
pub fn tokenize_normalized(n: &Normalized) -> Vec<(Token, Range<usize>)> {
    let mut runs: Vec<(Script, Range<usize>)> = Vec::new();
    for unit in units(&n.text) {
        if !is_token_script(unit.script) {
            continue;
        }
        match runs.last_mut() {
            // Units are contiguous, so a run continues only if nothing
            // (no space or punctuation) came between.
            Some((script, range)) if *script == unit.script && range.end == unit.range.start => {
                range.end = unit.range.end;
            }
            _ => runs.push((unit.script, unit.range)),
        }
    }
    runs.into_iter()
        .filter_map(|(script, range)| {
            let text = n.text.get(range.clone())?.to_owned();
            let original = n.map.to_original_range(range.clone());
            let token = Token {
                text,
                script,
                start: original.start,
                end: original.end,
            };
            Some((token, range))
        })
        .collect()
}

/// Normalize `input` (C2) and tokenize it (C4). Spans point into `input`.
pub fn tokenize(input: &str, v: RulesVersion) -> Vec<Token> {
    let n = normalize(input, v);
    tokenize_normalized(&n)
        .into_iter()
        .map(|(token, _)| token)
        .collect()
}
