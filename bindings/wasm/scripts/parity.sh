#!/usr/bin/env bash
# Native/WASM parity (T2.2, C17 "Parity output").
#
# parity-gen writes target/parity/native from every fixture subdirectory it
# has a handler for; test/parity.test.ts writes target/parity/wasm the same
# way and compares the two trees byte for byte. This script never lists
# fixture directories itself: handlers live in parity-gen and the test.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

cargo run -p parity-gen -- fixtures target/parity/native
pnpm --filter @pg-tamil/wasm test:parity
