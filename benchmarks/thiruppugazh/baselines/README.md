# Local comparison runs

Run from the repository root with Node 24, the workspace dependencies installed, and local PostgreSQL running via `pnpm db:up`. Leave `DATABASE_URL` unset to use the local Docker database. The database user needs permission to create disposable databases.

```sh
env -u DATABASE_URL pnpm bench:baselines \
  --edition <edition-directory> --labels <approved-dev.jsonl> --out <new-report.md>
```

The command accepts only approved development labels with two votes. It validates the labels against the parsed source, imports that same snapshot into an empty database, and drops the database after the run. It refuses to overwrite an existing report. The report includes hashes for the source manifest bytes, the parsed songs and the parsed labels, as well as the PostgreSQL locale and missed queries. Keep the report local until its inputs are cleared for redistribution.

- A searches NFC substrings with and without spaces.
- B uses PostgreSQL's simple text search configuration and includes tokenization details for misses.
- C uses independent letter transliteration and trigram word distance. It retains up to 100 candidates and accepts similarities of at least 0.50. This cutoff is a local benchmark choice.

All three also search pairs of neighbouring lines, as pg_tamil does. A pair counts for the song, not for a line.

Run `pnpm --filter @pg-tamil/baselines test` for a disposable fixture check. The formal G0 report still requires the permitted 20-song pilot, 50 pilot labels and a repeat run from a fresh database.

## Comparison with pg_tamil

Run D is the production search service. Build the WASM first (see the root README); `bench:report` does this itself. Both commands below read `labels/dev.jsonl`, which `pnpm labels:split` writes from approved labels, and use a disposable database.

```sh
env -u DATABASE_URL pnpm bench:compare --runs C,D --split dev \
  --edition <edition-directory> --g3 <reader-submissions.csv> \
  --out benchmarks/thiruppugazh/reports/G4-compare.md
env -u DATABASE_URL pnpm bench:report --split dev --edition <edition-directory>
```

- `bench:compare` reports metrics per category, the paired D − C difference with McNemar p-values, and whether each G4 criterion is met. A class below its label minimum never meets a criterion. `--g3` takes the CSV that `pnpm gate:g3` measured. Without it the opening-line criterion is not met.
- `bench:report` runs A–D and writes `reports/full-<split>-<time>.md` with a `.json` beside it. It reports unseen and alias-served queries separately, tests D against the strongest baseline, and lists labels that got worse since the previous report. The JSON holds label IDs and numbers, without query or lyric text.

The held-out split is scored once, by `bench:report --split test --final`, with the aliases that `pnpm aliases:freeze` wrote. [G8](../../../docs/gates/G8.md) has the steps. `bench:compare` never opens that split.
