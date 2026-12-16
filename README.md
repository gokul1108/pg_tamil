# pg_tamil

Tamil and Tanglish line search for PostgreSQL. It finds `முத்தைத்தரு பத்தித் திருநகை` from
`muthai tharu pathi`, from exact Tamil, and from spacing, typo and புணர்ச்சி variants.

A deterministic Rust core (`crates/tamil-core`, `crates/tamil-search`) is compiled to WASM and
runs in a Next.js Node.js server on managed PostgreSQL (Neon). A pgrx extension is a later option.

> **Status:** early implementation. The design is in
> [`pg_tamil-architecture-plan.md`](pg_tamil-architecture-plan.md) and the implementation specs are
> in [`specs/`](specs/README.md).

## Layout

| Path | What |
|---|---|
| `crates/tamil-core` | Normalization, letters, tokens, spans |
| `crates/tamil-search` | Keys, query plans, ranking |
| `crates/parity-gen` | Native output for native/WASM parity checks |
| `bindings/wasm` | `@pg-tamil/wasm` |
| `sql/` | Migrations, roles, locale gate |
| `examples/thiruppugazh/` | Reference app, importer, data access |
| `benchmarks/thiruppugazh/` | Evaluation harness, baselines, label tools |
| `fixtures/` | Editions and independent test fixtures |
| `docker/` | Local PostgreSQL 17 and PgBouncer (transaction mode) |

## Development

Requirements: Rust (pinned in `rust-toolchain.toml`), Node.js 24, pnpm 10, Docker, and
`wasm-pack`.

```sh
pnpm db:up                     # PostgreSQL on 54317, PgBouncer on 64317
pnpm install
cargo test --workspace
wasm-pack build bindings/wasm --target nodejs --release
pnpm -r test
```

The local database credentials (`pgtamil`/`pgtamil`) are a throwaway for development only.
Real credentials come from the environment and are never committed.

## Try the search API

After the development steps above, run the production route checks locally.

```sh
pnpm --filter @pg-tamil/app build
pnpm --filter @pg-tamil/app test:e2e search
```

The runner creates a disposable database, imports the five-song sample with search keys,
starts Next.js on port 3100, and removes the database afterward. Leave `DATABASE_URL`
unset to use local Docker. The test for
`GET /api/search?edition=pilot-edition&q=muthai%20tharu%20pathi` expects song 6, line 1
with score 6873. Its UTF-16 highlight spans units 0 through 18, ending just before unit 19.

To serve an imported edition, supply `DATABASE_URL_READER` and an `EDITION_REVISIONS`
JSON map such as `{"pilot-edition":"2026-12-01"}` before starting the app. The
[importer](examples/thiruppugazh/importer/src/cli.ts) uses `DATABASE_URL_WRITER`
to populate both source rows and search keys. Keep writer credentials out of the search service.

Search has a three-second deadline. Configure the reader's database statement timeout
separately to bound SQL already in progress. The per-IP limit of 30 requests per minute
uses an in-memory token bucket in each Node process. The trusted proxy must overwrite
`X-Forwarded-For` or append the client address as the last entry. Requests with no valid
address share a bucket. Each process keeps up to 10,000 addresses. Evicting the least recently used
address resets its allowance when it returns.

See the [G3 evidence and reader protocol](docs/gates/G3.md) for the separate pilot check.

## Licence

Code is licensed under [Apache-2.0](LICENSE). Lyric text in fixtures is limited and marked; see
`specs/phases.md` (Global constraints).
