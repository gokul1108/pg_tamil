#!/usr/bin/env bash
# Native/WASM parity (T2.2, C17 "Parity output"), and pgrx when it is available (T6.3).
#
# parity-gen writes target/parity/native from every fixture subdirectory it
# has a handler for; test/parity.test.ts writes target/parity/wasm the same
# way and compares the two trees byte for byte. This script never lists
# fixture directories itself: handlers live in parity-gen and the test.
#
# With PG_TAMIL_PGRX_URL set to a local server that has the pg_tamil extension,
# parity-gen also writes target/parity/pgrx through the SQL functions, and that
# tree must equal the native one too.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

cargo run -p parity-gen -- fixtures target/parity/native
pnpm --filter @pg-tamil/wasm test:parity

if [ -n "${PG_TAMIL_PGRX_URL:-}" ]; then
  cargo run -p parity-gen -- --pgrx fixtures target/parity/pgrx
  diff -r target/parity/native target/parity/pgrx
  echo "parity: native, wasm and pgrx are byte-identical in: $(cd target/parity/pgrx && echo *)"
fi
