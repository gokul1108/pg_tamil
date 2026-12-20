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

Run `pnpm --filter @pg-tamil/baselines test` for a disposable fixture check. The formal G0 report still requires the permitted 20-song pilot, 50 pilot labels and a repeat run from a fresh database.
