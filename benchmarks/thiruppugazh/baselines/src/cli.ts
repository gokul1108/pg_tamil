import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { importSnapshot, parseManifest } from '@pg-tamil/importer/source';
import { migrate, testDatabase, withClient } from '@pg-tamil/sql/db';
import { loadLabels, type Label } from '@pg-tamil/harness/src/labels.ts';
import { validateLabels } from '@pg-tamil/label-tools/validate';
import { firstAcceptedRank, songHitAt } from '@pg-tamil/harness/src/metrics.ts';
import { renderReport } from '@pg-tamil/harness/src/report.ts';
import { runSystem, type QueryOutcome } from '@pg-tamil/harness/src/run.ts';
import { runA } from './runA.ts';
import { describeRunB, runB } from './runB.ts';
import { buildIndex, runC } from './runC.ts';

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
  const db = await testDatabase();
  const pool = new pg.Pool({ connectionString: db.url });
  try {
    await withClient(db.url, migrate);
    const client = await pool.connect();
    let id;
    try { id = (await importSnapshot(client, manifest)).editionId; } finally { client.release(); }
    await buildIndex(pool, id);
    const runs = [];
    for (const system of [runA(pool, id), runB(pool, id), runC(pool, id)]) {
      runs.push(await runSystem(system, labels));
    }
    const misses = runs.flatMap(run => run.outcomes.filter(missed).map(({ label }) => ({
      system: run.system, id: label.id, query: label.query, expected: label.accept,
      expectedSong: label.accept_song, category: label.category,
    })));
    const info = await withClient(db.url, c => describeRunB(c,
      misses.filter(m => m.system === 'B').map(m => m.query)));
    if (!info.locale.pass) throw new Error('Local PostgreSQL locale gate failed');
    const block = (x: unknown) => JSON.stringify(x, null, 2).split('\n').map(line => '    ' + line).join('\n');
    return [
      renderReport(runs),
      '## Baseline settings',
      'A uses NFC substrings and space removal. B uses the PostgreSQL simple configuration because the default installation lacks a Tamil configuration. C uses independent letter transliteration, the nearest 100 trigram matches and a 0.50 word similarity cutoff.',
      '## Input and locale gate', block({
        manifest_sha256: manifest.manifest_sha256,
        songs_sha256: createHash('sha256').update(JSON.stringify(manifest.songs)).digest('hex'),
        labels_sha256: createHash('sha256').update(JSON.stringify(labels)).digest('hex'),
        locale: info.locale,
      }),
      '## Top-five misses and false positives', block(misses),
      '## Run B tokenization for missed queries', block(info.debug), '',
    ].join('\n\n');
  } finally {
    try { await pool.end(); } finally { await db.drop(); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    edition: { type: 'string' }, labels: { type: 'string' }, out: { type: 'string' },
  }});
  if (!values.edition || !values.labels || !values.out) {
    throw new Error('Usage: pnpm bench:baselines --edition <dir> --labels <file> --out <new.md>');
  }
  const labels = await loadLabels(values.labels, { env: {} });
  const report = await baselineReport(values.edition, labels);
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, report, { flag: 'wx' });
}
