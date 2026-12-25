# Operations

How to install, upgrade and roll back the `pg_tamil` extension, and what this release does not cover yet. The application itself does not need the extension: it uses the same core as WASM.

## Install

The extension supports PostgreSQL 16, 17 and 18 with a UTF-8 database. The `server` image in [docker/pgrx/Dockerfile](../docker/pgrx/Dockerfile) is the official `postgres` image with the extension files added.

```sql
CREATE EXTENSION pg_tamil;
SELECT extversion FROM pg_extension WHERE extname = 'pg_tamil';
```

Creating it needs a superuser. Its functions run for any role. They read no tables and change nothing.

## Two parts

The extension has SQL objects in each database and one library file (`pg_tamil.so`) on the server. Every version uses the same file name, so **the library is always the one that was installed last**, whatever `extversion` says.

## Upgrade

1. Install the new files on the server. Replace the library with a new file, as package managers and `install` do. Do not write into the old file, as a plain `cp` does: sessions that have it loaded can crash.
2. In each database that has the extension, run `ALTER EXTENSION pg_tamil UPDATE;`. The new library also works with the SQL objects of the old version, so there is no hurry.
3. Replace the open connections. A session keeps the library it has loaded until it ends. With PgBouncer, run `RECONNECT;` on its admin console, because the connections it holds to the server outlive those of the clients. Restarting PostgreSQL also does it.

From the first release on, an upgrade never changes what a rules version returns for keys, plans and ranking, so stored keys, generated columns and indexes stay valid and need no rebuild. Version 1.0.1 changes no SQL object. It exists to prove this path.

## Roll back

First decide which part has the problem.

**The library.** Reinstalling an older SQL version does not bring the older code back. Install the files of the older release again and replace the connections as above, or start the older Docker image. If the SQL objects are newer than that release, roll those back first.

**The SQL objects.** There is no downgrade script, so reinstall the older version:

```sql
-- Note these first. Removing the extension loses them.
SELECT extnamespace::regnamespace FROM pg_extension WHERE extname = 'pg_tamil';
SELECT p.oid::regprocedure, p.proacl FROM pg_proc p
JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
JOIN pg_extension e ON d.refclassid = 'pg_extension'::regclass AND d.refobjid = e.oid
WHERE e.extname = 'pg_tamil' AND p.proacl IS NOT NULL;

BEGIN;
DROP EXTENSION pg_tamil;
CREATE EXTENSION pg_tamil SCHEMA public VERSION '1.0.0'; -- the schema from above
COMMIT;
-- Then repeat your own GRANT and REVOKE statements.
```

`DROP EXTENSION` stops with an error if a generated column, index, view or SQL function such as those in [examples/sql](../examples/sql/README.md) uses one of its functions. Drop those objects first and create them again afterwards. **Do not use `CASCADE`** to get past the error: it deletes the generated columns and indexes without asking.

The server needs `pg_tamil--1.0.0.sql` in its extension directory. The Docker image has it. After `cargo pgrx install`, copy it from [crates/pg-tamil/sql](../crates/pg-tamil/sql).

## Reader feedback and privacy

The search app can store what people type. Settle these points before you open it to the public.

| Where | What it holds |
|---|---|
| `search_feedback` | For each press of Correct or Wrong: the search text, the line, the answer and the time. The API also accepts a note of up to 1,000 characters. No name or address |
| Access logs of your proxy or host | Usually the address of the visitor and the full search, because a search is a `GET` request with the text in the URL |

- **Tell people.** The app says what the two buttons save. Add who runs the site, how long you keep it and how to reach you.
- **Delete it on time.** Nothing expires by itself. Choose a period and run this every day as the database owner. The reader and writer roles cannot delete feedback.

  ```sql
  DELETE FROM search_feedback WHERE created_at < now() - interval '90 days';
  ```

  Backups keep deleted rows until they expire themselves.
- **Shorten the logs.** Leave the query string out of them, or keep them only for a few days.
- **Do not publish feedback.** People who press a button have not agreed to that. For queries that you may publish, use the [reader study](../benchmarks/thirukkural/README.md#ask-real-readers).

## What is tested

`pnpm test:pgrx-upgrade` runs in CI on all three majors. It installs 1.0.0, stores keys in a generated column and an index, upgrades, and rolls back. It first checks native Rust against the hand-derived fixtures. At each step it then compares every parity fixture with native Rust, byte for byte, and checks fixed answers for the functions those fixtures do not cover. It also checks that an upgraded database has exactly the functions of a fresh install.

This covers the SQL objects only. The same library is used throughout, because no earlier release exists. Going back to an older library has not been tested.

## Deferred

These are designed or named in the [plan](../pg_tamil-architecture-plan.md) but are not built. Only rules version 1 exists, so nothing needs the first two yet.

| Deferred | Why it matters | Before it is needed |
|---|---|---|
| Dual writes during a rules upgrade | While version 2 keys are backfilled, an edit writes only version 1 keys. The edited line would have no current version 2 keys | Write both versions in the edit transaction, then check that every line has keys at its current `source_revision` before switching |
| Rollback of a partly backfilled version | Searches ask for one rules version, so partial version 2 rows are never read. But nothing removes them | A tested command that deletes one version's keys and statistics in batches and marks the version retired |
| Scale beyond 1 million lines | Latency and index size have been measured only on much smaller editions | A run on a generated corpus of that size, including index build time and the trigram search |
