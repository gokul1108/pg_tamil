# The search app and its one-off database setup, for docker/example/compose.yml.
# The build context is the repository root, filtered by Dockerfile.dockerignore.
FROM rust:1.98.1-trixie AS wasm
ENV RUSTUP_TOOLCHAIN=1.98.1
RUN rustup target add wasm32-unknown-unknown \
 && cargo install --locked wasm-pack --version 0.15.1
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY resources resources
COPY bindings bindings
RUN wasm-pack build bindings/wasm --target nodejs --release

FROM node:24-trixie-slim
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 COREPACK_HOME=/opt/corepack
RUN corepack enable && mkdir -p /opt/corepack /srv/pg-tamil && chown node /opt/corepack /srv/pg-tamil
USER node
WORKDIR /srv/pg-tamil
COPY --chown=node . .
COPY --chown=node --from=wasm /src/bindings/wasm/pkg bindings/wasm/pkg
RUN pnpm install --frozen-lockfile && pnpm --filter @pg-tamil/app build
WORKDIR /srv/pg-tamil/examples/thiruppugazh/app
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "--port", "3000"]
