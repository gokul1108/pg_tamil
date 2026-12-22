# Toolchain for the pg_tamil extension (T6.1, T6.2): pinned Rust, pinned
# cargo-pgrx, and one PostgreSQL major from PGDG with its server headers.
#
#   docker build --build-arg PG_MAJOR=17 -t pg-tamil-pgrx:17 docker/pgrx
#
# The build context is this directory only. Sources are mounted at run time;
# see scripts/pgrx.sh.
FROM rust:1.98.1-trixie

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bison ca-certificates clang flex libclang-dev pkg-config postgresql-common \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && rm -rf /var/lib/apt/lists/*

RUN rustup component add rustfmt clippy

# Must equal the pgrx version in crates/pg-tamil/Cargo.toml. 0.19.5 is the
# newest release that the pinned Rust can build.
RUN cargo install --locked cargo-pgrx --version 0.19.5 --root /usr/local

ARG PG_MAJOR=17
# Do not let the package create a cluster: pgrx makes its own.
RUN mkdir -p /etc/postgresql-common \
 && echo 'create_main_cluster = false' > /etc/postgresql-common/createcluster.conf \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      "postgresql-${PG_MAJOR}" "postgresql-server-dev-${PG_MAJOR}" \
 && rm -rf /var/lib/apt/lists/*

# initdb refuses root. `cargo pgrx test` installs into the server's own
# directories, so the build user owns those two.
RUN useradd --create-home --shell /bin/bash pgrx \
 && chown -R pgrx "/usr/share/postgresql/${PG_MAJOR}/extension" "/usr/lib/postgresql/${PG_MAJOR}/lib" \
 && mkdir -p /work /target "/usr/local/cargo/registry" \
 && chown -R pgrx /work /target /usr/local/cargo

USER pgrx
# USER: pgrx-tests connects as $USER, which Docker does not set.
# RUSTUP_TOOLCHAIN: use the image's Rust as it is. rust-toolchain.toml would make
# rustup download the WASM target in every container.
ENV USER=pgrx PG_MAJOR=${PG_MAJOR} CARGO_TARGET_DIR=/target RUSTUP_TOOLCHAIN=1.98.1
RUN cargo pgrx init "--pg${PG_MAJOR}=/usr/lib/postgresql/${PG_MAJOR}/bin/pg_config"
WORKDIR /work/crates/pg-tamil
