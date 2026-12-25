import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { RUNS, sha256, withEdition } from '@pg-tamil/baselines/src/edition.ts';
import { loadSqlSearch, runS } from '@pg-tamil/baselines/src/runS.ts';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { runSystem, type RunResult, type SearchSystem } from '@pg-tamil/harness/src/run.ts';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { warmUp } from './report.ts';

const WASM = new URL('../../../bindings/wasm/pkg/pg_tamil_wasm_bg.wasm', import.meta.url);

/** The PostgreSQL server that has the extension, if there is one. */
export const extensionServer = () => process.env.PG_TAMIL_PGRX_URL || undefined;

export interface Measured {
  /** A to D, then S if a server has the extension. */
  runs: RunResult[];
  environment: object;
}

/** Runs every system on the same labels. `then` can ask run D more questions before its database goes. */
export async function measure<T>(
  manifest: EditionManifest, labels: readonly Label[], then?: (d: SearchSystem, run: RunResult) => Promise<T>,
): Promise<Measured & { extra: T | undefined }> {
  const warmedUp = async (system: SearchSystem) => {
    await runSystem(system, warmUp(labels));
    return runSystem(system, labels);
  };
  const server = extensionServer();
  const sql = server ? [await withEdition(manifest, [], async ({ pool }) => {
    await loadSqlSearch(pool, manifest);
    return warmedUp(runS(pool, manifest));
  }, server)] : [];
  return withEdition(manifest, RUNS, async ({ systems, pool }) => {
    const { rows } = await pool.query<{ server_version: string }>('SHOW server_version');
    const runs: RunResult[] = [];
    for (const system of systems) runs.push(await warmedUp(system));
    return {
      extra: await then?.(systems.at(-1)!, runs.at(-1)!),
      runs: [...runs, ...sql],
      environment: {
        postgres: rows[0]!.server_version, node: process.version, cpu: cpus()[0]?.model ?? 'unknown',
        source_sha256: manifest.manifest_sha256, queries_sha256: sha256(labels), bundle_sha256: BUNDLE_SHA256,
        // The bundle holds the rules only, so this tells two versions of the core apart.
        wasm_sha256: createHash('sha256').update(await readFile(WASM)).digest('hex'),
      },
    };
  });
}
