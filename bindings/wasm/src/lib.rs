//! WASM bindings (stub, T0.1). T2.1 adds the analysis exports (C12).

use wasm_bindgen::prelude::*;

/// The rules version this build implements.
#[wasm_bindgen(js_name = rulesVersion)]
pub fn rules_version() -> u32 {
    u32::from(tamil_core::RulesVersion::V1)
}
