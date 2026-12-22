# pg_tamil

Tamil and Tanglish line search for PostgreSQL. It finds `முத்தைத்தரு பத்தித் திருநகை` from
`muthai tharu pathi`, from exact Tamil, and from spacing, typo and புணர்ச்சி variants.

A deterministic Rust core (`crates/tamil-core`, `crates/tamil-search`) is compiled to WASM and
runs in a Next.js Node.js server on managed PostgreSQL (Neon). An optional
PostgreSQL extension (`crates/pg-tamil`) offers the same functions in SQL on servers you run yourself.

> **Status:** early implementation. The design is in
> [`pg_tamil-architecture-plan.md`](pg_tamil-architecture-plan.md) and the implementation specs are
> in [`specs/`](specs/README.md).

## Quick start

With Docker, from a clean clone:

```sh
docker compose -f docker/example/compose.yml up --build
```

Open <http://localhost:3000> and search for `muthai tharu pathi`. The first build takes several
minutes. If port 3000 is taken, put `APP_PORT=3400` in front of the command. The passwords in the
example are public, so use it only on your own machine.

**Guides:** [English](docs/en/README.md) · [தமிழ்](docs/ta/README.md) (draft)

## Layout

| Path | What |
|---|---|
| `crates/tamil-core` | Normalization, letters, tokens, spans |
| `crates/tamil-search` | Keys, query plans, ranking |
| `crates/pg-tamil` | PostgreSQL extension (pgrx) for 16, 17 and 18 |
| `crates/parity-gen` | Native and SQL output for the parity checks |
| `bindings/wasm` | `@pg-tamil/wasm` |
| `sql/` | Migrations, roles, locale gate |
| `examples/thiruppugazh/` | Reference app, importer, data access |
| `benchmarks/thiruppugazh/` | Evaluation harness, baselines, label tools |
| `fixtures/` | Editions and independent test fixtures |
| `docker/` | Local PostgreSQL 17 and PgBouncer (transaction mode), extension images, the example |
| `docs/` | Guides, operations, gate records, licence audit |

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

## Search and review

After configuring the reader and editions above, run `pnpm --filter @pg-tamil/app start`
and open `http://localhost:3100/`. Choose an edition if several are configured.
Search for `muthai tharu pathi` or `முத்தை சரவண` in the sample. Follow a song link
to see the matching lines in context. Correct and Wrong record the query and line ID
in `search_feedback`. The reader has insert-only access to feedback. Feedback requests
have a 16 KiB body limit and a separate per-IP allowance of 30 requests per minute.

For alias review, run a separate private instance with `DATABASE_URL_WRITER` and
`ADMIN_TOKEN`. Configure an authenticated reverse proxy to overwrite `x-admin-token`
with that secret for authorized reviewers on both `/admin/aliases` and
`/api/admin/aliases`. Keep the secret out of browser code and URLs.
Use the search API's `line_id` and UTF-8 byte offsets into `original_line` (end exclusive).
The review page highlights the proposed range. Approval indexes the alias immediately.
Editing the original text invalidates the alias. Propose a new range against the edited line.

Run the production checks against a disposable sample database with
`pnpm --filter @pg-tamil/app test:e2e` after building. Set `E2E_PORT=3317` if
port 3100 is occupied. The runner generates its own admin token.

## Neon rehearsal

Run `pnpm test:neon` after the development setup to exercise the latency runner
against local PostgreSQL. The [Neon walkthrough](docs/neon.md) separates this
local check from the billable live measurements required for G5.

## PostgreSQL extension

`scripts/pgrx.sh 17` tests the extension in Docker, so it needs no local pgrx or PostgreSQL
headers. It also takes 16 and 18. To try the functions:

```sh
docker compose -f docker/compose.yml up -d --wait --build postgres-native
docker compose -f docker/compose.yml exec postgres-native psql -U pgtamil
```

```sql
CREATE EXTENSION pg_tamil;
SELECT tamil_explain_match('முத்தைத்தரு பத்தித் திருநகை', 'muthai tharu pathi', 'literature', 1);
```

See the [function reference](docs/en/sql-functions.md), [operations](docs/operations.md) and the
[G6 evidence](docs/gates/G6.md) for parity with the WASM build.

## Licence

Code is licensed under [Apache-2.0](LICENSE), with a [notice](NOTICE) for code ported from
PostgreSQL. Lyric text in fixtures is limited and marked. See the [rights matrix](docs/licences.md).
