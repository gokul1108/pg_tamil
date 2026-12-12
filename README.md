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

## Licence

Code is licensed under [Apache-2.0](LICENSE). Lyric text in fixtures is limited and marked; see
`specs/phases.md` (Global constraints).
