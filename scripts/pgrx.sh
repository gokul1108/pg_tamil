#!/usr/bin/env bash
# Run a command in the pgrx toolchain image for one PostgreSQL major (T6.1, T6.2).
#
#   scripts/pgrx.sh 17                        # cargo pgrx test pg17
#   scripts/pgrx.sh 17 cargo fmt --check      # any other command, in crates/pg-tamil
#
# The repository is mounted read-only. Build output stays in Docker volumes
# named pg-tamil-pgrx-*, so nothing is written to the working tree. To change
# crates/pg-tamil/Cargo.lock, set PGRX_WRITE=1.
set -euo pipefail

major=${1:?usage: scripts/pgrx.sh <16|17|18> [command...]}
shift
case $major in 16 | 17 | 18) ;; *) echo "unsupported PostgreSQL major: $major" >&2; exit 2 ;; esac
cd "$(dirname "${BASH_SOURCE[0]}")/.."

image=pg-tamil-pgrx:$major
if [ -z "${PGRX_SKIP_BUILD:-}" ]; then
  docker build --quiet -f docker/pgrx/Dockerfile --target toolchain \
    --build-arg "PG_MAJOR=$major" -t "$image" . >/dev/null
fi

features=(--no-default-features --features "pg$major")
if [ $# -eq 0 ]; then
  set -- cargo pgrx test "pg$major" --cargo=--locked "${features[@]}"
fi

mode=ro
[ -n "${PGRX_WRITE:-}" ] && mode=rw
exec docker run --rm --init \
  -v "$PWD:/work:$mode" \
  -v "pg-tamil-pgrx-target-$major:/target" \
  -v "pg-tamil-pgrx-registry:/usr/local/cargo/registry" \
  "$image" "$@"
