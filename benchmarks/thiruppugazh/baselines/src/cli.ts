import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { parseManifest } from '@pg-tamil/importer/source';
import { withClient } from '@pg-tamil/sql/db';
import { DEFAULT_LABELS_DIR, loadLabels, loadSplit, songFamilies, type Label } from '@pg-tamil/harness/src/labels.ts';
import { recordedHash } from '@pg-tamil/label-tools/freeze-check';
import { validateLabels } from '@pg-tamil/label-tools/validate';
import { firstAcceptedRank, songHitAt } from '@pg-tamil/harness/src/metrics.ts';
import { renderReport } from '@pg-tamil/harness/src/report.ts';
import { runSystem, type QueryOutcome } from '@pg-tamil/harness/src/run.ts';
import { sha256, withEdition } from './edition.ts';
import { describeRunB } from './runB.ts';

function missed(outcome: QueryOutcome) {
  const { label, result } = outcome;
  if (label.category === 'negative') return result.status === 'ok';
  if (label.accept.length) return (firstAcceptedRank(outcome) ?? Infinity) > 5;
  return songHitAt({ system: '', outcomes: [outcome] }, 5) !== 1;
}

/** Rehearsals may pass generated cases in memory. File inputs always use loadLabels. */
export async function baselineReport(dir: string, labels: Label[]) {
  if (!labels.length || labels.some(label => label.split !== 'dev')) {
    throw new Error('Baseline report requires nonempty development labels');
  }
  const manifest = await parseManifest(dir);
  validateLabels(labels, manifest);
  return withEdition(manifest, ['A', 'B', 'C'], async ({ systems, url }) => {
    const runs = [];
    for (const system of systems) {
      runs.push(await runSystem(system, labels));
    }
    const misses = runs.flatMap(run => run.outcomes.filter(missed).map(({ label }) => ({
      system: run.system, id: label.id, query: label.query, expected: label.accept,
      expectedSong: label.accept_song, category: label.category,
    })));
    const info = await withClient(url, c => describeRunB(c,
      misses.filter(m => m.system === 'B').map(m => m.query)));
    const block = (x: unknown) => JSON.stringify(x, null, 2).split('\n').map(line => '    ' + line).join('\n');
    return [
      renderReport(runs),
      '## Baseline settings',
      'A uses NFC substrings and space removal. B uses the PostgreSQL simple configuration because the default installation lacks a Tamil configuration. C uses independent letter transliteration, the nearest 100 trigram matches and a 0.50 word similarity cutoff.',
      '## Input and locale gate', block({
        manifest_sha256: manifest.manifest_sha256,
        songs_sha256: sha256(manifest.songs),
        labels_sha256: sha256(labels),
        locale: info.locale,
      }),
      '## Top-five misses and false positives', block(misses),
      '## Run B tokenization for missed queries', block(info.debug), '',
    ].join('\n\n');
  });
}

/**
 * The working file that `labels:split` reads still marks every label as dev, held-out
 * ones included. Once the split is frozen, only labels of its dev families may be scored.
 */
async function refuseHeldOut(labels: Label[], dir: string) {
  if (await recordedHash(dir) === null) return;
  const dev = songFamilies(await loadSplit('dev', { dir }));
  const stray = labels.find(label => !dev.has(label.song_family));
  if (stray) throw new Error(`${stray.id}: song family ${stray.song_family} is not in the frozen dev split`);
}

/** pnpm bench:baselines. `dir` holds the frozen split, if there is one. */
export async function baselines(args: string[], dir = DEFAULT_LABELS_DIR) {
  const { values } = parseArgs({ args, options: {
    edition: { type: 'string' }, labels: { type: 'string' }, out: { type: 'string' },
  }});
  if (!values.edition || !values.labels || !values.out) {
    throw new Error('Usage: pnpm bench:baselines --edition <dir> --labels <file> --out <new.md>');
  }
  const labels = await loadLabels(values.labels, { env: {} });
  await refuseHeldOut(labels, dir);
  const report = await baselineReport(values.edition, labels);
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, report, { flag: 'wx' });
}

if (import.meta.main) await baselines(process.argv.slice(2));
