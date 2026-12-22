import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { parseManifest } from '@pg-tamil/importer/source';
import { validateLabels } from '@pg-tamil/label-tools/validate';
import { renderComparison } from '@pg-tamil/harness/src/compare.ts';
import { loadSplit, SPLITS, type LoadLabelsOptions, type Split } from '@pg-tamil/harness/src/labels.ts';
import { presentCategories, renderReport } from '@pg-tamil/harness/src/report.ts';
import { runSystem } from '@pg-tamil/harness/src/run.ts';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { RUNS, sha256, withEdition, type RunName } from './edition.ts';
import { renderGate } from './gates.ts';

/** Where labels and authorizations are read from. The CLI uses the defaults. */
export type LabelSource = Pick<LoadLabelsOptions, 'env' | 'changesPath'> & { dir?: string };

export function splitName(value: string | undefined): Split {
  const split = SPLITS.find(s => s === value);
  if (!split) throw new Error(`--split must be one of ${SPLITS.join(', ')}`);
  return split;
}

function runNames(value = ''): RunName[] {
  const names = value.split(',').map(name => RUNS.find(run => run === name));
  if (names.some(name => name === undefined) || new Set(names).size !== names.length) {
    throw new Error(`--runs takes distinct names from ${RUNS.join(',')}`);
  }
  return names as RunName[];
}

/** pnpm bench:compare. Writes the report to --out, which must not exist yet. */
export async function compare(args: string[], source: LabelSource = {}): Promise<void> {
  const { values } = parseArgs({ args, options: {
    runs: { type: 'string' }, split: { type: 'string' }, final: { type: 'boolean' },
    edition: { type: 'string' }, out: { type: 'string' },
  }});
  if (!values.edition || !values.out) {
    throw new Error('Usage: pnpm bench:compare --runs C,D --split dev|test [--final] --edition <dir> --out <new.md>');
  }
  const names = runNames(values.runs);
  const split = splitName(values.split);
  const labels = await loadSplit(split, { ...source, final: values.final });
  const manifest = await parseManifest(values.edition);
  validateLabels(labels, manifest);
  const { runs, locale } = await withEdition(manifest, names, async ({ systems, locale }) => {
    const runs = [];
    for (const system of systems) runs.push(await runSystem(system, labels));
    return { runs, locale };
  });
  const [c, d] = ['C', 'D'].map(name => runs.find(run => run.system === name));
  const report = [
    renderReport(runs),
    ...(c && d ? [
      '## Paired comparison\n\nThe difference is D − C on the same queries. Its interval resamples song families.',
      renderComparison(presentCategories(runs).map(category => [d, c, category])),
      renderGate(split === 'dev' ? 'G4' : 'G8', runs),
    ] : []),
    '## Inputs',
    JSON.stringify({
      split, manifest_sha256: manifest.manifest_sha256, songs_sha256: sha256(manifest.songs),
      labels_sha256: sha256(labels), bundle_sha256: BUNDLE_SHA256, locale,
    }, null, 2).split('\n').map(line => '    ' + line).join('\n'),
  ].join('\n\n') + '\n';
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, report, { flag: 'wx' });
}

if (import.meta.main) {
  try {
    await compare(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
