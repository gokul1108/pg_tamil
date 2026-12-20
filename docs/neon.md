# Running pg_tamil on Neon

## Rehearse locally first

Follow the [development setup](../README.md#development), then run `pnpm test:neon`
from the repository root. The test migrates a disposable local PostgreSQL database,
checks the locale, imports the sample and runs the search workload. It simulates
Neon's control API and clock waits. It never restarts a compute or writes a report.

## Prepare a dedicated branch

Live work requires H1 approval for branch creation, compute size and restarts.
Create a PostgreSQL 17 project in the intended application region and a
[child branch](https://neon.com/docs/introduction/branching) for the rehearsal.
Use a dedicated compute with scale to zero enabled. Keep application traffic,
monitors and SQL editors off that branch during measurement. Never point the
benchmark at production, even when production is a non-default branch.

Inject secrets through the environment. Keep them out of shell arguments, logs,
source control and client bundles. Use the same branch and database throughout.

| Variable | Connection | Scope |
| --- | --- | --- |
| DATABASE_URL_OWNER | Direct owner | Migrations, grants and locale check |
| DATABASE_URL_WRITER | Direct tamil_writer | Import, backfill and private alias administration |
| DATABASE_URL_READER | Pooled tamil_reader | Search, feedback and benchmark |
| NEON_API_KEY, NEON_PROJECT_ID | Control API | Benchmark process only |

Use Neon connection strings with TLS enabled. The reader hostname must include
the [pooler suffix](https://neon.com/docs/connect/connection-pooling).
The benchmark accepts the standard sslmode and channel_binding URL options.

## Initialize and verify

With the direct owner URL injected, run the migration helper from the repository root.
Migration 0001 enables pg_trgm, btree_gist and btree_gin. Migration 0003 creates
the application roles through SQL and grants only the required privileges.
Do not create these roles in the console. See [Neon role management](https://neon.com/docs/manage/roles).

```sh
node --input-type=module <<'JS'
import { migrate, withClient } from './scripts/db.ts';
try {
  if (!process.env.DATABASE_URL_OWNER) throw new Error();
  console.log(await withClient(process.env.DATABASE_URL_OWNER, migrate));
} catch {
  console.error('Owner migration failed');
  process.exitCode = 1;
}
JS
DATABASE_URL="$DATABASE_URL_OWNER" pnpm locale-gate
```

Stop unless the gate returns `"pass": true`. In a private owner psql session,
set each password interactively and enable login. Store the resulting credentials
in the secret manager. Verify neither role has elevated memberships.

```sql
\password tamil_reader
\password tamil_writer
ALTER ROLE tamil_reader LOGIN;
ALTER ROLE tamil_writer LOGIN;
```

With the writer URL injected in a separate process, load the sample from the repository root.

```sh
pnpm --filter @pg-tamil/importer run import "$PWD/fixtures/editions/sample"
```

For Vercel, set DATABASE_DRIVER to `neon`, DATABASE_URL_READER to the pooled
reader string and EDITION_REVISIONS to `{"pilot-edition":"2026-12-01"}`
for the sample. Supply each preview with its own branch configuration. Build
the WASM package and library before building the Next.js app. Keep owner, writer
and control-plane credentials out of the public deployment. Follow the
[private admin setup](../README.md#search-and-review) for alias curation.

## Measure search latency

Only after approval, inject the pooled reader URL, EDITION_REVISIONS and the
two control API variables. No owner or writer credentials are needed here.
Confirm the target database and project before running this command. It performs
20 [compute restarts](https://neon.com/docs/reference/api/endpoints/restart-project-endpoint)
and 20 independent suspend/resume cycles. At a five-minute timeout, the waits
alone take over 100 minutes.

```sh
pnpm neon:latency --queries fixtures/search/plan-table.jsonl
```

The runner measures the server-side search function, including WASM and database
work, without HTTP routing, rate limits or network time from a browser. It keeps
one Node process and its edition cache. Each search reads document frequencies for its query skeletons in parallel with candidate retrieval.
Each regime cycles through the query file in order.

- Warm up once per query, then time 200 sequential searches.
- Close the reader pool before each restart. Wait for all operations and active
  compute, then time only the first search, including reconnection.
- Close the pool, wait past the suspend timeout and confirm idle state via the
  control API. Time only the first search after suspension, including wakeup.

No SQL probe precedes a cold or resume sample. Restart and idle waits are excluded.
The runner interprets Neon timeout zero as the default 300 seconds. It rejects
disabled suspension. A failed run leaves any previous report in place.
On success, check the new `benchmarks/thiruppugazh/reports/neon-latency.json`
for counts 200/20/20, nearest-rank p50 and p95 in microseconds, the configured
compute range, region, pool mode and timeout. Only real measurements count for G5.

## Rehearse each backfill on a fresh branch

The current [backfill](../examples/thiruppugazh/lib/db/backfill.ts) accepts only
the version compiled into the loaded WASM bundle. Its [registration helper](../examples/thiruppugazh/lib/db/rules.ts)
immediately marks that version active. The unique index `rules_one_active`
prevents two active versions of the same profile. Running a new version while
the old one is active will fail.

1. Take a fresh child branch with no application traffic. Record the parent
   version and digest and verify the branch target. Keep the parent unchanged.
2. For a same-version rebuild, verify the digest matches and skip to step 3.
   For a new version, build the candidate WASM first. **Only on the isolated
   child**, use the direct writer to mark the previous active literature version
   ready. Check that exactly the recorded version and digest are returned.
   The child has no active version until backfill registers the candidate.
   Keep it isolated throughout the rebuild.

   ```sql
   UPDATE rules_versions SET status = 'ready'
   WHERE profile = 'literature' AND status = 'active'
   RETURNING version, bundle_sha256;
   ```

3. From the candidate checkout, call `backfill(writer, RULES_VERSION)` with
   the direct writer pool. It rebuilds statistics for touched editions.
   Rebuild alias keys with `rebuildAliasSearch(writer, RULES_VERSION)`.
   Test interruption and rerun, a concurrent edit through the same bundle,
   and revision consistency. Inspect plans with EXPLAIN (ANALYZE, BUFFERS),
   then run parity and the authorized evaluation.
4. Rehearse rollback by pointing the isolated test client at a fresh copy of
   the unchanged parent with the previous bundle. Verify the recorded version,
   digest and sample searches. The child is disposable. Do not promote it
   or use this sequence for live dual writes or in-place production rollback.
