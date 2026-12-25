import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { RUNS, sha256, withEdition } from '@pg-tamil/baselines/src/edition.ts';
import { runSystem, type RunResult, type SearchSystem } from '@pg-tamil/harness/src/run.ts';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { compareNative } from '@pg-tamil/baselines/src/runE.ts';
import { loadSqlSearch, runS } from '@pg-tamil/baselines/src/runS.ts';
import { diagnose } from './diagnose.ts';
import { loadKural } from './kural.ts';
import { buildSets, loadSources } from './queries.ts';
import { rankOf, renderKural, warmUp } from './report.ts';

const WASM = new URL('../../../bindings/wasm/pkg/pg_tamil_wasm_bg.wasm', import.meta.url);

const INTRO = `# Thirukkural benchmark

Runs A to D search the 1,330 kurals of Project Madurai's page for queries that a script built. See [how it works](../README.md).

- **A** is PostgreSQL substring search, **B** is PostgreSQL full-text search, and **C** is a plain letter-by-letter transliteration with trigram matching. All three search single lines and also the two lines of a kural joined together.
- **D** is pg_tamil in the application. **S**, if shown, is [the SQL example](../../../examples/sql/README.md), with pg_tamil as an extension and no application.

**These are not queries typed by readers.** The figures do not count towards gate G4.`;

/** pnpm bench:kural [--round <n>] --out <new.md> */
export async function benchKural(out: string, round = 1): Promise<void> {
  const manifest = await loadKural();
  const sources = await loadSources();
  const sets = buildSets(manifest, sources, { round });
  const labels = sets.flatMap(s => s.labels);
  const server = process.env.PG_TAMIL_PGRX_URL;
  const warmedUp = async (system: SearchSystem) => {
    await runSystem(system, warmUp(labels));
    return runSystem(system, labels);
  };
  const sql = server ? await withEdition(manifest, [], async ({ pool }) => {
    await loadSqlSearch(pool, manifest);
    return warmedUp(runS(pool, manifest));
  }, server) : undefined;
  const report = await withEdition(manifest, RUNS, async ({ systems, pool }) => {
    const { rows } = await pool.query<{ server_version: string }>('SHOW server_version');
    const runs: RunResult[] = [];
    for (const system of systems) runs.push(await warmedUp(system));
    const missed = runs.at(-1)!.outcomes.filter(o => /^roman-couplet-\d/.test(o.label.id) && rankOf(o) !== 1);
    const diagnosis = await diagnose(systems.at(-1)!, missed, kural => sources.romanised[Number(kural) - 1]!.map(l => l.toLowerCase()));
    return renderKural(sets, sql ? [...runs, sql] : runs, {
      round, postgres: rows[0]!.server_version, node: process.version, cpu: cpus()[0]?.model ?? 'unknown',
      source_sha256: manifest.manifest_sha256, queries_sha256: sha256(labels), bundle_sha256: BUNDLE_SHA256,
      // The bundle holds the rules only, so this tells two versions of the core apart.
      wasm_sha256: createHash('sha256').update(await readFile(WASM)).digest('hex'),
    }, diagnosis);
  });
  const extension = server
    ? await compareNative(manifest, labels.map(l => l.query), { server, rounds: 0 }).then(r =>
      `pg_tamil ${r.extension} on PostgreSQL ${r.postgres} gave the same response as the application for ${r.queries - r.differences.length} of ${r.queries} queries.`)
    : 'Not run. It needs `PG_TAMIL_PGRX_URL`.';
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${INTRO}\n\n${report}\n## The PostgreSQL extension\n\n${extension}\n`, { flag: 'wx' });
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' }, round: { type: 'string', default: '1' } } });
    const round = Number(values.round);
    if (!values.out || !Number.isInteger(round) || round < 1) throw new Error('Usage: pnpm bench:kural [--round <n>] --out <new.md>');
    await benchKural(values.out, round);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
