# Benchmarks

[தமிழ்](../ta/benchmarks.md) · **English** · [Guide](README.md)

## What can be repeated today

First do the [development setup](../../README.md#development). These need nothing but the repository:

| Question | Command |
|---|---|
| Are Rust and WASM the same, byte for byte? | `bindings/wasm/scripts/parity.sh` |
| Does the extension work on PostgreSQL 17? (Also 16 and 18) | `scripts/pgrx.sh 17` |
| Does search in the database equal search in the application? | See below |
| How well does it search a second text, the Thirukkural? | `pnpm bench:kural --out tmp/kural.md` ([Thirukkural results](../../benchmarks/thirukkural/README.md)) |
| Does the Neon latency tool work, on a local database? | `pnpm test:neon` |

```sh
docker compose -f docker/compose.yml up -d --wait --build postgres-native
export PG_TAMIL_PGRX_URL=postgres://pgtamil:pgtamil@localhost:54318/pgtamil # local throwaway credential
pnpm bench:native --edition fixtures/editions/sample --out tmp/run-e.md
```

## What needs data that is not here

Search quality is measured on a licensed edition and on queries that people reviewed. Neither exists in this repository yet, so **no quality figure is official**.

| Run | What it searches with |
|---|---|
| A | PostgreSQL substring search |
| B | PostgreSQL full-text search |
| C | A separate letter-by-letter transliteration with trigram matching. It does not use pg_tamil |
| D | pg_tamil in the application |
| E | pg_tamil with planning and ranking in the database. The application still runs the search queries |
| S | [Search in plain SQL](../../examples/sql/README.md), with the extension and no application. Only in the Thirukkural benchmark |

A, B and C also search each pair of neighbouring lines joined together, so a query that runs over two lines is a fair test for them.

```sh
pnpm labels:validate <labels.jsonl> --edition <edition>
pnpm bench:baselines --edition <edition> --labels <labels.jsonl> --out <baselines.md>          # A, B and C
pnpm bench:compare --runs C,D --split dev --edition <edition> --out <compare.md>
```

`--split dev` always reads `benchmarks/thiruppugazh/labels/dev.jsonl`. Each command refuses to overwrite a report.

The labelled queries come in two parts. `dev` is for improving the search. `test` stays closed until one final run that the project owner approves, because a test that has been looked at no longer tests anything. Until then the commands refuse to open it ([the final run](../gates/G8.md)).

## Reading a report

- **Hit@1** and **Hit@5**: how often a right line is first, or among the first five.
- **False confident**: how often the search gives an answer to a query that has none. Lower is better.
- **p50** and **p95**: half, or 95%, of the searches were at least this fast. Compare them only when they come from the same machine and run.

`bench:compare` prints checksums of the songs, the labels and the rules, `bench:baselines` those of the songs and labels, and `bench:native` that of the songs. Compare two reports only if the songs and labels are the same.

The [local reports](../benchmarks/sabha-local.md) used generated queries on a private corpus. They helped development. They do not show how well the search serves real readers.
