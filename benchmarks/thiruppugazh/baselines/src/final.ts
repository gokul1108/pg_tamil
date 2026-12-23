/**
 * The final run on the held-out split (phases.md, gate G8). `prepareFinalRun`
 * checks everything that needs no held-out label before it opens that file, and
 * `scoreOnce` makes sure that one frozen split is scored once.
 */
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EditionManifest } from '@pg-tamil/importer/source';
import {
  DEFAULT_CHANGES_PATH, DEFAULT_LABELS_DIR, finalAuthorization, loadSplit, recordedAuthorizations, songFamilies, type Label,
} from '@pg-tamil/harness/src/labels.ts';
import type { Environment } from '@pg-tamil/harness/src/fullReport.ts';
import { recordedHash } from '@pg-tamil/label-tools/freeze-check';
import { validateLabels } from '@pg-tamil/label-tools/validate';
import { aliasesPath, readAliases, type FrozenAlias } from './aliases.ts';
import type { LabelSource } from './compare.ts';

type Final = NonNullable<Environment['final']>;
type RunRecord = Final & { git_sha: string; started_at: string };

const refuse = (why: string): never => { throw new Error(`refusing the final run: ${why}`); };
const alreadyScored = (path: string) => refuse(`these held-out labels were already scored, see ${path}`);

/** One record for each frozen split, so a new split can have its own final run. */
const recordPath = (reportsDir: string, labelsHash: string) => join(reportsDir, `final-run-${labelsHash.slice(0, 12)}.json`);

/** The last `alias freeze: <sha256>` line (list markers allowed) and the text after it. */
function lastAliasFreeze(changes: string): { sha256: string; after: string } | undefined {
  const last = [...changes.matchAll(/^[ \t]*(?:[-*+][ \t]+)?alias freeze:[ \t]*([0-9a-f]{64})[ \t]*$/gm)].at(-1);
  return last && { sha256: last[1]!, after: changes.slice(last.index + last[0].length) };
}

export async function prepareFinalRun(
  manifest: EditionManifest,
  { dir = DEFAULT_LABELS_DIR, env, changesPath = DEFAULT_CHANGES_PATH, reportsDir, git }: LabelSource & { reportsDir: string; git: Environment['git'] },
): Promise<{ labels: Label[]; aliases: FrozenAlias[]; final: Final }> {
  const authorization = finalAuthorization(env) ?? refuse('PG_TAMIL_FINAL_AUTH is not set');
  const labelsHash = await recordedHash(dir) ?? refuse('the held-out split is not frozen');
  const record = recordPath(reportsDir, labelsHash);
  if (await access(record).then(() => true, () => false)) alreadyScored(record);
  if (git.dirty) refuse('there are uncommitted or untracked files, so the report could not name the code it measured');

  const { aliases, sha256 } = await readAliases(aliasesPath(dir));
  const freeze = lastAliasFreeze(await readFile(changesPath, 'utf8')) ?? refuse(`no "alias freeze: <sha256>" line in ${changesPath}`);
  if (sha256 !== freeze.sha256) refuse(`${aliasesPath(dir)} differs from the recorded alias freeze`);
  if (!recordedAuthorizations(freeze.after).has(authorization)) {
    refuse(`authorization ${authorization} is not recorded below the last alias freeze in ${changesPath}`);
  }

  const dev = await loadSplit('dev', { dir });
  validateLabels(dev, manifest);
  const devFamilies = songFamilies(dev);
  for (const { id, song_number } of aliases) {
    if (!devFamilies.has(song_number)) refuse(`alias ${id}: song ${song_number} is not in a dev song family`);
  }

  const labels = await loadSplit('test', { dir, env, changesPath, final: true, sha256: labelsHash });
  for (const family of songFamilies(labels)) {
    if (devFamilies.has(family)) refuse(`song family ${family} is in both splits`);
  }
  validateLabels([...dev, ...labels], manifest);
  return { labels, aliases, final: { authorization, labels_file_sha256: labelsHash, aliases_file_sha256: sha256 } };
}

/**
 * The labels with `alias_served` set by what the frozen aliases can do, because the
 * split was frozen before they were curated. A label is alias-served when an alias
 * is on a song it accepts, whatever a system answers. A negative label accepts no
 * song, so a wrong answer that an alias causes always counts.
 */
export function asServed(labels: readonly Label[], aliases: readonly FrozenAlias[]): Label[] {
  const songs = new Set(aliases.map((alias) => alias.song_number));
  return labels.map((label) => {
    const accepted = [...label.accept, ...(label.accept_song ? [label.accept_song] : [])];
    const served = label.alias_served || accepted.some(({ song_number }) => songs.has(song_number));
    return { ...label, alias_served: label.category !== 'negative' && served };
  });
}

/**
 * Runs `score` if nobody has scored these held-out labels, and leaves a record in
 * `reportsDir` that blocks every later run. Only a failure inside `score`, which
 * has shown no result, removes the record again.
 */
export async function scoreOnce<T>(reportsDir: string, record: RunRecord, score: () => Promise<T>): Promise<T> {
  const path = recordPath(reportsDir, record.labels_file_sha256);
  await mkdir(reportsDir, { recursive: true });
  await writeFile(path, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') alreadyScored(path);
    throw error;
  });
  try {
    return await score();
  } catch (error) {
    await rm(path);
    throw error;
  }
}
