import { mkdir, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { RUNS, sha256, withEdition } from '@pg-tamil/baselines/src/edition.ts';
import { runSystem, type RunResult } from '@pg-tamil/harness/src/run.ts';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { loadKural } from './kural.ts';
import { buildSets, loadSources } from './queries.ts';
import { renderKural } from './report.ts';

const INTRO = `# Thirukkural benchmark

Runs A to D search the 1,330 kurals of Project Madurai's page for queries that a script built. See [how it works](../README.md).

- **A** is PostgreSQL substring search, **B** is PostgreSQL full-text search, and **C** is a plain letter-by-letter transliteration with trigram matching.
- **D** is pg_tamil.

**These are not queries typed by readers.** The figures do not count towards gate G4.`;

/** pnpm bench:kural --out <new.md> */
export async function benchKural(out: string): Promise<void> {
  const manifest = await loadKural();
  const sets = buildSets(manifest, await loadSources());
  const labels = sets.flatMap(s => s.labels);
  const report = await withEdition(manifest, RUNS, async ({ systems, pool }) => {
    const { rows } = await pool.query<{ server_version: string }>('SHOW server_version');
    const runs: RunResult[] = [];
    // The first queries of a run pay for connections and caches, so they run once untimed.
    for (const system of systems) {
      await runSystem(system, labels.slice(0, 50));
      runs.push(await runSystem(system, labels));
    }
    return renderKural(sets, runs, {
      postgres: rows[0]!.server_version, node: process.version, cpu: cpus()[0]?.model ?? 'unknown',
      source_sha256: manifest.manifest_sha256, queries_sha256: sha256(labels), bundle_sha256: BUNDLE_SHA256,
    });
  });
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${INTRO}\n\n${report}`, { flag: 'wx' });
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' } } });
    if (!values.out) throw new Error('Usage: pnpm bench:kural --out <new.md>');
    await benchKural(values.out);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
