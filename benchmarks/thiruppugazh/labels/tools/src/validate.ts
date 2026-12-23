import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { labelsPath, loadLabels, SPLITS, type Label } from '@pg-tamil/harness/src/labels.ts';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';

// The harness LabelSchema enforces C17 and the CR-10 shapes: review states and
// verdicts, at most two distinct non-annotator votes, and distinct confusable
// keys that are not accepted lines. The checks below need the edition.

/** Shared checks for harness-parsed JSONL and new, schema-checked CSV proposals. */
export function validateLabels(labels: readonly Label[], edition: EditionManifest): void {
  // parseManifest guarantees contiguous 1-based line numbers (C16).
  const lengths = new Map(edition.songs.map(song => [song.song_number, song.lines.length]));
  const ids = new Set<string>();
  const queries = new Map<string, string>();

  for (const label of labels) {
    const { id, song_family, query } = label;
    const fail = (message: string): never => { throw new Error(`${id}: ${message}`); };
    // Reports print ids and never queries, so an id must not be one.
    if (!/^[\w.-]+$/.test(id) || id === query) throw new Error('a label id is a code of ASCII letters, digits, ".", "_" or "-", and never the query');
    if (ids.has(id)) fail('duplicate label id');
    ids.add(id);
    const key = JSON.stringify([song_family, query]);
    if (queries.has(key)) fail(`duplicate query in song family ${song_family} (also ${queries.get(key)})`);
    queries.set(key, id);
    if (song_family === '6' && label.split !== 'dev') fail('song family 6 must be in dev');
    if (label.edition_code !== edition.code) fail(`expected edition_code ${edition.code}`);
    if (label.edition_revision !== edition.revision) fail(`expected edition_revision ${edition.revision}`);


    function checkSong(song: string, field: string): number {
      return lengths.get(song) ?? fail(`${field}: unknown song_number ${song}`);
    }
    function checkLine(song: string, line: number, field: string): string {
      if (line > checkSong(song, field)) fail(`${field}: unknown line_no ${line} for song_number ${song}`);
      return JSON.stringify([song, line]);
    }
    const accepted = new Set(label.accept.map(line => checkLine(line.song_number, line.line_no, 'accept')));
    if (label.accept_song) {
      const { song_number, supporting_lines } = label.accept_song;
      checkSong(song_number, 'accept_song');
      for (const line of supporting_lines) {
        accepted.add(checkLine(song_number, line, 'accept_song.supporting_lines'));
      }
    }
    const seen = new Set<string>();
    for (const { song_number, line_no } of label.confusable) {
      const line = checkLine(song_number, line_no, 'confusable');
      if (accepted.has(line)) fail(`confusable contains accepted line ${line}`);
      if (seen.has(line)) fail(`duplicate confusable line ${line}`);
      seen.add(line);
    }
  }
}

const evaluationNames = new Set(SPLITS.map(split => basename(labelsPath(split))));
function isEvaluationPath(path: string): boolean {
  return evaluationNames.has(basename(path).toLowerCase());
}

/**
 * Validates a label file against C17, CR-10 and the given edition. The dev
 * file and the held-out test file (also through a symlink) must hold only
 * evaluation-eligible labels; working files may hold any review state.
 */
export async function validateFile(path: string, editionDir: string): Promise<Label[]> {
  const resolved = await realpath(path).catch(() => path);
  const requireEligible = isEvaluationPath(path) || isEvaluationPath(resolved);
  const labels = await loadLabels(path, { requireEligible });
  validateLabels(labels, await parseManifest(editionDir));
  return labels;
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { edition: { type: 'string' } } });
    if (positionals.length !== 1 || !values.edition) {
      throw new Error('Usage: pnpm labels:validate <jsonl> --edition <dir>');
    }
    const labels = await validateFile(positionals[0]!, values.edition);
    console.log(`Validated ${labels.length} labels`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
