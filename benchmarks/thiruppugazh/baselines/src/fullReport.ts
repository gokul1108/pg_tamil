import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import type pg from 'pg';
import { parseManifest } from '@pg-tamil/importer/source';
import { validateLabels } from '@pg-tamil/label-tools/validate';
import { loadSplit, SPLITS } from '@pg-tamil/harness/src/labels.ts';
import { fullReport, latestReport, writeFullReport, type Environment } from '@pg-tamil/harness/src/fullReport.ts';
import { runSystem } from '@pg-tamil/harness/src/run.ts';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { loadAliases } from './aliases.ts';
import type { LabelSource } from './compare.ts';
import { RUNS, sha256, withEdition } from './edition.ts';
import { prepareFinalRun } from './final.ts';
import { renderRelease } from './gates.ts';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const REPORTS_DIR = join(REPO_ROOT, 'benchmarks', 'thiruppugazh', 'reports');

async function gitState(): Promise<Environment['git']> {
  const git = async (...args: string[]) => (await promisify(execFile)('git', ['-C', REPO_ROOT, ...args])).stdout.trim();
  return { sha: await git('rev-parse', 'HEAD'), dirty: await git('status', '--porcelain', '--untracked-files=no') !== '' };
}

/** The compiled core that `@pg-tamil/wasm` loads. It is not in git, so its hash is recorded. */
const coreHash = async () =>
  createHash('sha256').update(await readFile(join(REPO_ROOT, 'bindings', 'wasm', 'pkg', 'pg_tamil_wasm_bg.wasm'))).digest('hex');

/** Approved aliases by content, so the hash does not depend on database IDs. */
async function aliasState(pool: pg.Pool): Promise<Environment['aliases']> {
  const { rows } = await pool.query(`
    SELECT s.song_number, l.line_no, a.line_sha256, a.span_start_byte, a.span_end_byte, a.alias_text
    FROM line_aliases a JOIN song_lines l ON l.id=a.line_id JOIN songs s ON s.id=l.song_id
    WHERE a.review_state='approved'
    ORDER BY s.song_number COLLATE "C", l.line_no, a.span_start_byte, a.span_end_byte, a.alias_text COLLATE "C"`);
  return { approved: rows.length, sha256: sha256(rows) };
}

const finalRunNote = ({ authorization, earlier_runs: earlier }: NonNullable<Environment['final']>) =>
  `Final run with authorization \`${authorization}\`. ${earlier === 0
    ? 'No earlier final run is on record.'
    : `Earlier final runs on record: ${earlier}. The held-out split was meant to be used once.`}`;

type Options = LabelSource & {
  reportsDir?: string;
  now?: Date;
  /** The state of the measured code. Tests replace it, since they run on uncommitted code. */
  git?: Environment['git'];
};

/**
 * pnpm bench:report. Returns the path of the new Markdown report. With
 * `--split test --final` it is the one command that scores the held-out split: it
 * loads the frozen aliases and adds the G8 criteria.
 */
export async function benchReport(
  args: string[], { reportsDir = REPORTS_DIR, now = new Date(), git: gitOverride, ...source }: Options = {},
): Promise<string> {
  const { values } = parseArgs({ args, options: {
    split: { type: 'string' }, final: { type: 'boolean' }, edition: { type: 'string' },
  }});
  if (!values.edition) throw new Error('Usage: pnpm bench:report --split dev|test [--final] --edition <dir>');
  const split = SPLITS.find((s) => s === values.split);
  if (!split) throw new Error(`--split must be one of ${SPLITS.join(', ')}`);
  const labels = await loadSplit(split, { ...source, final: values.final });
  const manifest = await parseManifest(values.edition);
  validateLabels(labels, manifest);
  const previous = await latestReport(reportsDir, split);
  const git = gitOverride ?? await gitState();
  const prepared = split === 'test' ? await prepareFinalRun(labels, { ...source, reportsDir, git }) : undefined;
  const { runs, database } = await withEdition(manifest, RUNS, async ({ systems, pool, id, locale }) => {
    if (prepared) {
      await loadAliases(pool, id, prepared.aliases);
      await pool.query('ANALYZE');
    }
    const { rows } = await pool.query<{ server_version: string }>('SHOW server_version');
    const database = { postgres: rows[0]!.server_version, locale_gate: { ...locale }, aliases: await aliasState(pool) };
    const runs = [];
    for (const system of systems) runs.push(await runSystem(system, labels));
    return { runs, database };
  });
  const environment: Environment = {
    generated_at: now.toISOString(),
    hardware: {
      cpu: cpus()[0]?.model ?? 'unknown', cores: cpus().length,
      memory_gib: Math.round(totalmem() / 2 ** 30), platform: `${process.platform} ${process.arch}`,
    },
    node: process.version,
    ...database,
    corpus: {
      code: manifest.code, revision: manifest.revision,
      manifest_sha256: manifest.manifest_sha256, songs_sha256: sha256(manifest.songs),
    },
    labels_sha256: sha256(labels), bundle_sha256: BUNDLE_SHA256, core_wasm_sha256: await coreHash(), git,
    ...(prepared && { final: prepared.final }),
  };
  const stamp = now.toISOString().replace(/\.\d+/, '').replace(/[-:]/g, '');
  const path = join(reportsDir, `full-${split}-${stamp}.md`);
  const sections = prepared ? [finalRunNote(prepared.final), renderRelease(runs)] : [];
  await writeFullReport(fullReport({ runs, split, environment, previous, sections }), path);
  return path;
}

if (import.meta.main) {
  try {
    console.log(await benchReport(process.argv.slice(2)));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
