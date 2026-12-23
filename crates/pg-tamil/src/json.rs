//! `jsonb` arguments.

use pgrx::callconv::{Arg, ArgAbi};
use pgrx::nullable::Nullable;
use pgrx::prelude::*;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::error::{SqlError, invalid};

/// 2,500 candidates with lines of 4,096 bytes and all their keys fit.
const MAX_JSONB_BYTES: usize = 64 << 20;
/// General conventions: every integer is one that JavaScript can represent.
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

/// A `jsonb` argument that has not been checked yet. `pgrx::JsonB` panics on
/// values `serde_json` cannot read, such as `1e400` or deep nesting, and so
/// raises an internal error. This raises `InvalidInput` from [`JsonArg::read`].
pub struct JsonArg(Result<Value, String>);

impl JsonArg {
    /// The value as `T`. It must also be exactly what `T` writes: serde alone
    /// would read a record from an array of its fields.
    pub fn read<T: DeserializeOwned + Serialize>(self, name: &str) -> Result<T, SqlError> {
        read(&self.value(name)?, name)
    }

    pub fn value(self, name: &str) -> Result<Value, SqlError> {
        let value = self
            .0
            .map_err(|e| invalid(format!("cannot read {name}: {e}")))?;
        if !integers_are_safe(&value) {
            return Err(invalid(format!(
                "{name}: integers must be within ±(2^53 - 1)"
            )));
        }
        Ok(value)
    }
}

#[cfg(any(test, feature = "pg_test"))]
impl From<Value> for JsonArg {
    fn from(value: Value) -> Self {
        JsonArg(Ok(value))
    }
}

/// See [`JsonArg::read`].
pub fn read<T: DeserializeOwned + Serialize>(value: &Value, name: &str) -> Result<T, SqlError> {
    let parsed = T::deserialize(value).map_err(|e| invalid(format!("invalid {name}: {e}")))?;
    match serde_json::to_value(&parsed) {
        Ok(written) if written == *value => Ok(parsed),
        _ => Err(invalid(format!(
            "invalid {name}: records must be objects with every field"
        ))),
    }
}

/// `serde_json` limits the depth, so this recursion is bounded.
fn integers_are_safe(v: &Value) -> bool {
    match v {
        Value::Number(n) => {
            n.is_f64() || n.as_i64().map(i64::unsigned_abs).or(n.as_u64()) <= Some(MAX_SAFE_INTEGER)
        }
        Value::Array(items) => items.iter().all(integers_are_safe),
        Value::Object(fields) => fields.values().all(integers_are_safe),
        _ => true,
    }
}

impl FromDatum for JsonArg {
    unsafe fn from_polymorphic_datum(
        datum: pg_sys::Datum,
        is_null: bool,
        _: pg_sys::Oid,
    ) -> Option<Self> {
        if is_null {
            return None;
        }
        // SAFETY: the SQL signature makes this a jsonb datum. The size is read
        // from its header, before it is detoasted.
        let bytes = unsafe { pg_sys::toast_raw_datum_size(datum) };
        if bytes > MAX_JSONB_BYTES {
            return Some(JsonArg(Err(format!(
                "{bytes} bytes is over the limit of {MAX_JSONB_BYTES}"
            ))));
        }
        // SAFETY: jsonb_out takes one jsonb, detoasts it itself and returns a
        // NUL-terminated string in the current memory context.
        let text = unsafe {
            pgrx::direct_function_call::<&core::ffi::CStr>(pg_sys::jsonb_out, &[Some(datum)])
        }?;
        let value = serde_json::from_slice(text.to_bytes()).map_err(|e| e.to_string());
        // SAFETY: jsonb_out allocated `text`, and nothing refers to it now.
        unsafe { pg_sys::pfree(text.as_ptr().cast_mut().cast()) };
        Some(JsonArg(value))
    }
}

// SAFETY: the same conversion as pgrx uses for its own JsonB.
unsafe impl<'fcx> ArgAbi<'fcx> for JsonArg {
    unsafe fn unbox_arg_unchecked(arg: Arg<'_, 'fcx>) -> Self {
        // SAFETY: the caller promises a jsonb argument. The functions are
        // STRICT, so it is not null.
        unsafe { arg.unbox_arg_using_from_datum() }
            .unwrap_or_else(|| JsonArg(Err("it is null".to_owned())))
    }

    unsafe fn unbox_nullable_arg(arg: Arg<'_, 'fcx>) -> Nullable<Self> {
        // SAFETY: as above.
        unsafe { arg.unbox_arg_using_from_datum().into() }
    }
}

pgrx::impl_sql_translatable!(JsonArg, "jsonb");
