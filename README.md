# pg_tamil

**Tamil search for PostgreSQL.** Find Tamil text from exact Tamil, from Tamil typed in Latin letters (Tanglish), or from either with a spelling mistake.

| You type | It finds |
|---|---|
| `agara mudhala ezhuthellam` | அகர முதல எழுத்தெல்லாம் ஆதி |
| `muthai tharu pathi` | முத்தைத்தரு பத்தித் திருநகை |
| `muthai tharu pathi thirnagai` (a letter missing) | முத்தைத்தரு பத்தித் திருநகை |

PostgreSQL's own search compares characters, so a Latin query never finds Tamil text. pg_tamil turns both into the same sound-based key, which ordinary PostgreSQL indexes can search. It then checks each result against the original text. It uses fixed rules, with no language model and no outside service.

It was built for lines of verse and is tested on songs and the Thirukkural. The text functions work on any Tamil text. Search quality on prose, names or addresses has not been measured.

**Guides:** [English](docs/en/README.md) · [தமிழ்](docs/ta/README.md) (draft)

**On this page:** [Quick start](#quick-start) · [Status](#status) · [Comparison](#comparison) · [Install the extension](#postgresql-extension) · [Search in SQL](#search-in-sql) · [Hybrid search](#hybrid-search) · [Development](#development) · [Contribute](CONTRIBUTING.md)

## Quick start

With Docker, from a clone of this repository:

```sh
docker compose -f docker/example/compose.yml up --build
```

Open <http://localhost:3000> and search for `muthai tharu pathi`. The first build takes several
minutes. If port 3000 is taken, put `APP_PORT=3400` in front of the command. The passwords in the
example are public, so use it only on your own machine.

## Two ways to use it

| | PostgreSQL extension | In your application (WASM) |
|---|---|---|
| Use it for | Your own SQL, indexes and generated columns | The search app and its API |
| Needs | A PostgreSQL 16, 17 or 18 server you can install files on | Node.js 24 and PostgreSQL 17 with `pg_trgm`, `btree_gin` and `btree_gist` |
| Managed PostgreSQL | No, unless your provider installs it | Yes, by design. Not yet checked on a live Neon database |

Both are built from the same Rust code. CI checks that they build the same search keys and rank the same lines in the same way. The app fetches those lines with its own SQL. With the extension, you fetch them yourself, for example with [this complete search](examples/sql/README.md).

## Status

No version has been released yet. Build it from source.

| Feature | State |
|---|---|
| Tamil letters, length, normalization and tokens | ✅ Works |
| Search by exact Tamil, Tanglish, joined or split words, and small typing mistakes | ✅ Works |
| Search across two neighbouring lines | ✅ Works |
| Complete search in plain SQL, without the app | ✅ Works, [with a few limits](examples/sql/README.md#what-the-app-does-and-this-does-not) |
| Explanation and highlighting of each match | ✅ Works |
| Extension for PostgreSQL 16, 17 and 18, with a tested upgrade | ✅ Works |
| Search app with an API, feedback and reviewed spellings (aliases) | ✅ Works |
| Benchmark on the Thirukkural | ✅ Works, with queries made by a script |
| Benchmark with queries from real readers | 🟨 [The form and the scoring are ready](benchmarks/thirukkural/README.md#ask-real-readers). The queries are not collected |
| Neon | 🟨 Tested on a local stand-in only |
| Tamil guide | 🟨 Draft. A Tamil reader has to check it |
| Search playground in the browser | ⬜ Planned. Until then, use the [quick start](#quick-start) |
| Packages on GitHub Releases | ⬜ Planned |
| PGXN | ⬜ Planned |
| Project website | ⬜ Planned |
| Search by meaning | Not part of pg_tamil. [Combine it](#hybrid-search) with a vector search |

## Comparison

How often the right answer comes first, among the 1,330 kurals of the Thirukkural:

| Query | Queries | Substring, spaces ignored | Full-text search | Transliteration + `pg_trgm` | **pg_tamil** |
|---|---:|---:|---:|---:|---:|
| Tamil, one full line | 200 | 100% | 100% | 100% | **100%** |
| Tamil, a line without its spaces | 200 | 100% | 0% | 100% | **100%** |
| Tamil, one confused letter (ர/ற, ல/ள/ழ, ன/ண) | 200 | 0% | 0% | 100% | **99.5%** |
| Tanglish, one full line | 400 | 0% | 0% | 92.5% | **99.8%** |
| Tanglish, the first two words | 200 | 0% | 0% | 92.0% | **99.5%** |
| Tanglish, a line with one typing mistake | 200 | 0% | 0% | 83.0% | **95.0%** |
| Tanglish, the whole kural | 200 | 0% | 0% | 97.0% | **100%** |
| Tanglish, the whole kural with two typing mistakes | 200 | 0% | 0% | 88.0% | **98.0%** |
| *Wrong answers, when two kurals are mixed (lower is better)* | 200 | 0% | 0% | 43.5% | **0%** |
| *Time per search, median / 95th percentile* | all | 9.4 / 10.2 ms | 3.8 / 4.4 ms | 7.1 / 10.6 ms | **6.4 / 15.4 ms** |

- **A script made these queries.** Real readers spell in more ways, so expect lower figures from them.
- The transliteration column is a simple letter-by-letter baseline written for this comparison. It is not another product. All three baselines also search the two lines of a kural joined together.
- [Plain SQL](examples/sql/README.md) gives the same answers and scores as the app. The times in the table are from the app.
- One ranking rule was improved with earlier rounds of this benchmark. These queries are new, but the text is the same.
- The times are from one laptop with a local database.

To repeat it, do the [development setup](#development) first. It takes about a minute and a half:

```sh
export DATABASE_URL=postgres://pgtamil:pgtamil@localhost:54317/pgtamil # local throwaway credential
pnpm bench:kural --round 3 --out tmp/kural.md
```

See the [full report](benchmarks/thirukkural/reports/2026-12-25-round-3.md), with every miss, and [how it works](benchmarks/thirukkural/README.md).

## PostgreSQL extension

It needs PostgreSQL 16, 17 or 18, a UTF-8 database, and a superuser to create it.

**With Docker.** This builds the official `postgres` image with the extension added. Change `17` to `16` or `18` for another version.

```sh
docker build -f docker/pgrx/Dockerfile --target server --build-arg PG_MAJOR=17 -t pg-tamil-server:17 .
docker run -d --name pg-tamil -e POSTGRES_PASSWORD=change-me -p 127.0.0.1:5433:5432 pg-tamil-server:17
docker exec -it pg-tamil psql -U postgres
```

**On your own server.** You need Rust 1.98.1 or newer, `clang`, and the PostgreSQL server headers (`postgresql-server-dev-17` on Debian and Ubuntu).

```sh
cargo install --locked cargo-pgrx --version 0.19.5
cargo pgrx init --pg17="$(command -v pg_config)"
cd crates/pg-tamil
cargo pgrx install --release --sudo --cargo=--locked --no-default-features --features pg17 --pg-config "$(command -v pg_config)"
```

Check that `pg_config --version` shows the server you mean. For another version, change `17` in all three places.

**Then, in your database:**

```sql
CREATE EXTENSION pg_tamil;
SELECT tamil_explain_match('முத்தைத்தரு பத்தித் திருநகை', 'muthai tharu pathi', 'literature', 1);
```

See the [function reference](docs/en/sql-functions.md), and [operations](docs/operations.md) for upgrades and rollback.

## Search in SQL

[examples/sql/search.sql](examples/sql/search.sql) is a complete search in one file. It needs only the extension and `pg_trgm`, and gives the same answers as the app in the comparison above. For the Docker container above:

```sh
docker exec -i pg-tamil psql -U postgres < examples/sql/search.sql
```

Then add lines and search. A passage is a song, a poem, or any text whose lines follow each other.

```sql
INSERT INTO lines (passage_id, line_no, line) VALUES
  (1, 1, 'அகர முதல எழுத்தெல்லாம் ஆதி'),
  (1, 2, 'பகவன் முதற்றே உலகு'),
  (2, 1, 'கற்றதனால் ஆய பயனென்கொல் வாலறிவன்');
REFRESH MATERIALIZED VIEW word_counts;  -- how common each word is

SELECT line, score FROM search_lines('agara mudhala ezhuthellam');
--  அகர முதல எழுத்தெல்லாம் ஆதி | 6906

SELECT * FROM search_passages('ezhuthellam aathi bagavan');  -- runs over two lines
--  1 | {1,2} | 6000
```

The [guide](examples/sql/README.md) covers your own tables, speed, and what only the app does.

## Hybrid search

pg_tamil finds words that people remember. A vector search finds text by meaning. This example continues the one above and combines the two with [pgvector](https://github.com/pgvector/pgvector), by reciprocal rank fusion: a line scores higher the nearer it is to the top of each list.

pg_tamil does not create embeddings. Use a model that knows Tamil, and set `vector(3)` to its size. The short vectors here are made up.

```sql
CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE lines ADD COLUMN embedding vector(3);
UPDATE lines SET embedding = '[1, 0, 0]'     WHERE id = 1;
UPDATE lines SET embedding = '[0.9, 0.3, 0]' WHERE id = 2;
UPDATE lines SET embedding = '[0, 1, 0]'     WHERE id = 3;

WITH spelling AS (
  SELECT id, row_number() OVER (ORDER BY score DESC, id) AS place
  FROM search_lines('pagavan mudhatre ulagu')           -- what the person typed
), meaning AS (
  SELECT id, row_number() OVER (ORDER BY distance, id) AS place
  FROM (
    SELECT id, embedding <=> '[1, 0.1, 0]' AS distance  -- the embedding of the same query
    FROM lines ORDER BY distance LIMIT 50
  ) nearest
)
SELECT id, l.line, round(coalesce(1.0 / (60 + s.place), 0) + coalesce(1.0 / (60 + m.place), 0), 4) AS score
FROM spelling s
FULL JOIN meaning m USING (id)
JOIN lines l USING (id)
ORDER BY score DESC, id
LIMIT 10;
--  2 | பகவன் முதற்றே உலகு | 0.0325
--  1 | அகர முதல எழுத்தெல்லாம் ஆதி | 0.0164
--  3 | கற்றதனால் ஆய பயனென்கொல் வாலறிவன் | 0.0159
```

The meaning search alone would put line 1 first. The spelling match moves line 2 above it. This shows the method. We have not measured whether it improves results.

A vector search always returns something, even when nothing fits. If "no result" matters to you, set a limit on `distance`.

The Docker image above does not include pgvector. To try it there, run `docker exec -u root pg-tamil sh -c 'apt-get update && apt-get install -y postgresql-17-pgvector'` first.

## Related work

- [`pg_trgm`](https://www.postgresql.org/docs/current/pgtrgm.html) compares spellings by groups of three letters. pg_tamil builds on it.
- [multilingual_fuzzy_match](https://www.mail-archive.com/pgsql-hackers@lists.postgresql.org/msg221555.html) is an extension that matches names written in different Indian scripts and in Latin letters. pg_tamil covers only Tamil and searches lines of text. We have not compared their results.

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

`scripts/pgrx.sh 17` tests the extension in Docker, so it needs no local pgrx or PostgreSQL
headers. It also takes 16 and 18.

## Layout

| Path | What |
|---|---|
| `crates/tamil-core` | Normalization, letters, tokens, spans |
| `crates/tamil-search` | Keys, query plans, ranking |
| `crates/pg-tamil` | PostgreSQL extension (pgrx) for 16, 17 and 18 |
| `crates/parity-gen` | Native and SQL output for the parity checks |
| `bindings/wasm` | `@pg-tamil/wasm` |
| `sql/` | Migrations, roles, locale gate |
| `examples/sql/` | Complete search in one SQL file |
| `examples/thiruppugazh/` | Reference app, importer, data access |
| `benchmarks/thiruppugazh/` | Evaluation harness, baselines, label tools |
| `benchmarks/thirukkural/` | Benchmark on the Thirukkural |
| `fixtures/` | Editions and independent test fixtures |
| `docker/` | Local PostgreSQL 17 and PgBouncer (transaction mode), extension images, the example |
| `docs/` | Guides, operations, gate records, licence audit |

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

## Search and review

After configuring the reader and editions above, run `pnpm --filter @pg-tamil/app start`
and open `http://localhost:3100/`. Choose an edition if several are configured.
Search for `muthai tharu pathi` or `முத்தை சரவண` in the sample. Follow a song link
to see the matching lines in context. Correct and Wrong record the query and line ID
in `search_feedback`. Read [the privacy notes](docs/operations.md#reader-feedback-and-privacy) before you host the app for others. The reader has insert-only access to feedback. Feedback requests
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
local check from the billable measurements on a live Neon database.

## Licence

Code is licensed under [Apache-2.0](LICENSE), with a [notice](NOTICE) for code ported from
PostgreSQL. Lyric text in fixtures is limited and marked. See the [rights matrix](docs/licences.md).
