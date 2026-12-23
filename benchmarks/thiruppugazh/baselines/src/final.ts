/**
 * The conditions of a final run (phases.md, gate G8). Everything is checked before
 * the first query is scored, because the held-out split is meant to be used once.
 */
import { readFile } from 'node:fs/promises';
import {
  DEFAULT_CHANGES_PATH, DEFAULT_LABELS_DIR, finalAuthorization, loadSplit, recordedAuthorizations, type Label,
} from '@pg-tamil/harness/src/labels.ts';
import { readReports, type Environment } from '@pg-tamil/harness/src/fullReport.ts';
import { frozenSplit } from '@pg-tamil/label-tools/freeze-check';
import { aliasesPath, readAliases, songFamilies, type FrozenAlias } from './aliases.ts';
import type { LabelSource } from './compare.ts';

/** The last `alias freeze: <sha256>` line (list markers allowed) and the text after it. */
function lastAliasFreeze(changes: string): { sha256: string; after: string } | undefined {
  const last = [...changes.matchAll(/^[ \t]*(?:[-*+][ \t]+)?alias freeze:[ \t]*([0-9a-f]{64})[ \t]*$/gm)].at(-1);
  return last && { sha256: last[1]!, after: changes.slice(last.index + last[0].length) };
}

/**
 * Checks what the authorization in `loadSplit` does not: committed code, an unused
 * authorization given after the alias freeze, unchanged frozen files, and aliases
 * on dev song families only. `labels` are the held-out labels.
 */
export async function prepareFinalRun(labels: readonly Label[], { dir = DEFAULT_LABELS_DIR, env, changesPath = DEFAULT_CHANGES_PATH, reportsDir, git }:
  LabelSource & { reportsDir: string; git: Environment['git'] },
): Promise<{ aliases: FrozenAlias[]; final: NonNullable<Environment['final']> }> {
  const refuse = (why: string): never => { throw new Error(`refusing the final run: ${why}`); };
  if (git.dirty) refuse('tracked files have uncommitted changes, so the report could not name the code it measured');

  const authorization = finalAuthorization(env) ?? refuse('PG_TAMIL_FINAL_AUTH is not set');
  const earlier = await readReports(reportsDir, 'test');
  if (earlier.some((r) => r.environment.final?.authorization === authorization)) {
    refuse(`authorization ${authorization} was already used`);
  }

  const labelsHash = await frozenSplit(dir) ?? refuse('the held-out split is not frozen');

  const { aliases, sha256 } = await readAliases(aliasesPath(dir));
  const freeze = lastAliasFreeze(await readFile(changesPath, 'utf8')) ?? refuse(`no "alias freeze: <sha256>" line in ${changesPath}`);
  if (sha256 !== freeze.sha256) refuse(`${aliasesPath(dir)} differs from the recorded alias freeze`);
  if (!recordedAuthorizations(freeze.after).has(authorization)) {
    refuse(`authorization ${authorization} must be recorded after the alias freeze`);
  }

  const heldOutFamilies = songFamilies(labels);
  const devFamilies = songFamilies(await loadSplit('dev', { dir }));
  for (const { id, song_number } of aliases) {
    if (heldOutFamilies.has(song_number)) refuse(`alias ${id}: song ${song_number} is in the held-out split`);
    if (!devFamilies.has(song_number)) refuse(`alias ${id}: song ${song_number} is not in a dev song family`);
  }
  return {
    aliases,
    final: { authorization, labels_file_sha256: labelsHash, aliases_file_sha256: sha256, earlier_runs: earlier.length },
  };
}
