# pg_tamil guide

[தமிழ்](../ta/README.md) · **English**

pg_tamil finds a line of Tamil verse from what a person remembers of it: exact Tamil, Tamil typed in Latin letters, or either with a small mistake.

| You type | It finds |
|---|---|
| `முத்தைத்தரு` | `முத்தைத்தரு பத்தித் திருநகை` |
| `muthai tharu pathi` | the same line |
| `muthai tharu pathi thirnagai` | the same line, with a letter missing |

- **Quick start**: this page
- [Neon guide](../neon.md): run it on managed PostgreSQL
- [SQL functions](sql-functions.md): use it from SQL on a server you run
- [Search in SQL](../../examples/sql/README.md): a complete search without the app
- [Corrections](corrections.md): report a wrong result or a missing spelling
- [Benchmarks](benchmarks.md): repeat the measurements
- [Operations](../operations.md): upgrade and roll back the extension

## Quick start

You need Docker with Compose, about 6 GB of disk space and a clone of this repository. The first build compiles everything from source and takes several minutes.

```sh
docker compose -f docker/example/compose.yml up --build
```

Open <http://localhost:3000> and search for `muthai tharu pathi`. If port 3000 is taken, put `APP_PORT=3400` in front of the command and open that port.

The example has five short songs, most of them made up for testing. It runs PostgreSQL 17 with the extension, PgBouncer and the search app. Its passwords are public, so use it only on your own machine and do not deploy it.

To try the SQL functions on the same database:

```sh
docker compose -f docker/example/compose.yml exec postgres psql -U owner pgtamil
```

To stop it and delete its data:

```sh
docker compose -f docker/example/compose.yml down -v
```

## Which way to use it

| | In the application (WASM) | In the database (extension) |
|---|---|---|
| Runs on | PostgreSQL 17 with `pg_trgm`, `btree_gin` and `btree_gist`, and a database that passes `pnpm locale-gate`. Neon should, but we have not checked it live yet | A PostgreSQL 16, 17 or 18 server you can install files on |
| Use it for | The search app and its API | Your own SQL, reports and generated columns |

Both use the same core. On every test fixture they give the same keys, plans and rankings for the same lines. Only the units of highlight positions differ. Start with the application.

## Search your own songs

1. Copy the layout of [the sample edition](../../fixtures/editions/sample): a `manifest.json` and one JSON file per song. Fill in `licence_terms` truthfully. You need the right to use the text.
2. Set up a database and its roles as in the [Neon guide](../neon.md#initialize-and-verify). The steps are the same on your own PostgreSQL 17. The locale check must pass.
3. Import it with the writer connection in `DATABASE_URL_WRITER`:

   ```sh
   pnpm --filter @pg-tamil/importer run import /path/to/edition
   ```

4. Start the app with `DATABASE_URL_READER` and `EDITION_REVISIONS` as in the [README](../../README.md#try-the-search-api).
