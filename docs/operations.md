# Operations

How to install, upgrade and roll back the `pg_tamil` extension, and what this release does not cover yet. The application itself does not need the extension: it uses the same core as WASM.

## Install

The extension supports PostgreSQL 16, 17 and 18 with a UTF-8 database. The `server` image in [docker/pgrx/Dockerfile](../docker/pgrx/Dockerfile) is the official `postgres` image with the extension files added.

```sql
CREATE EXTENSION pg_tamil;
SELECT extversion FROM pg_extension WHERE extname = 'pg_tamil';
```

Creating it needs a superuser. Its functions run for any role. They read no tables and change nothing.

## Upgrade

1. Install the new files on the server. The new library works with the SQL objects of the old version.
2. In each database that has the extension, run `ALTER EXTENSION pg_tamil UPDATE;`.
3. Reconnect. Open sessions keep the old library until they end.

An upgrade never changes the output of a rules version that has shipped, so stored keys, generated columns and indexes stay valid and need no rebuild. Version 1.0.1 changes no SQL object. It exists to prove this path.

## Roll back

PostgreSQL has no downgrade command. Reinstall the older version:

```sql
BEGIN;
DROP EXTENSION pg_tamil;
CREATE EXTENSION pg_tamil VERSION '1.0.0';
COMMIT;
```

`DROP EXTENSION` stops with an error if a generated column, index or view uses one of the functions. Drop those objects first and create them again afterwards. **Do not use `CASCADE`** to get past the error: it deletes the generated columns and indexes without asking.

The server needs `pg_tamil--1.0.0.sql` in its extension directory. The Docker image has it. After `cargo pgrx install`, copy it from [crates/pg-tamil/sql](../crates/pg-tamil/sql).

## What is tested

`pnpm test:pgrx-upgrade` runs in CI on all three majors. It installs 1.0.0, stores keys in a generated column and an index, upgrades, and rolls back. At each step it compares every parity fixture with native Rust, byte for byte. It also checks that an upgraded database has exactly the functions of a fresh install.

## Deferred

These are designed or named in the [plan](../pg_tamil-architecture-plan.md) but are not built. Only rules version 1 exists, so nothing needs the first two yet.

| Deferred | Why it matters | Before it is needed |
|---|---|---|
| Dual writes during a rules upgrade | While version 2 keys are backfilled, an edit writes only version 1 keys. The edited line would have no current version 2 keys | Write both versions in the edit transaction, then check that every line has keys at its current `source_revision` before switching |
| Rollback of a partly backfilled version | Searches ask for one rules version, so partial version 2 rows are never read. But nothing removes them | A tested command that deletes one version's keys and statistics in batches and marks the version retired |
| Scale beyond 1 million lines | Latency and index size have been measured only on much smaller editions | A run on a generated corpus of that size, including index build time and the trigram search |
