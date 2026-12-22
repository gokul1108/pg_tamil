# Two images for the pg_tamil extension. The build context is the repository
# root, filtered by Dockerfile.dockerignore.
#
#   toolchain  pinned Rust, pinned cargo-pgrx and one PostgreSQL major with its
#              headers. scripts/pgrx.sh mounts the sources into it (T6.1, T6.2).
#   server     the official postgres image with the extension installed (T6.3, T8.2).
#
#   docker build -f docker/pgrx/Dockerfile --target server --build-arg PG_MAJOR=17 .
ARG PG_MAJOR=17

FROM rust:1.98.1-trixie AS toolchain

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      bison ca-certificates clang flex libclang-dev pkg-config postgresql-common \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && rm -rf /var/lib/apt/lists/*

RUN rustup component add rustfmt clippy

# Must equal the pgrx version in crates/pg-tamil/Cargo.toml. 0.19.5 is the
# newest release that the pinned Rust can build.
RUN cargo install --locked cargo-pgrx --version 0.19.5 --root /usr/local

ARG PG_MAJOR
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

FROM toolchain AS package
COPY --chown=pgrx . /work
RUN cargo pgrx package --cargo=--locked --no-default-features --features "pg${PG_MAJOR}" \
      --pg-config "/usr/lib/postgresql/${PG_MAJOR}/bin/pg_config" --out-dir /work/out

# Both images are Debian trixie, so the library links against the same glibc.
FROM postgres:${PG_MAJOR} AS server
ARG PG_MAJOR
COPY --from=package /work/out/usr/ /usr/
# pgrx packages the upgrade scripts but not the older install scripts, which a
# rollback needs.
COPY crates/pg-tamil/sql/pg_tamil--1.0.0.sql /usr/share/postgresql/${PG_MAJOR}/extension/
