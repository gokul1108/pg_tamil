import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { labelsPath, loadLabels, SPLITS, type Label } from '@pg-tamil/harness/src/labels.ts';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';
import { z } from 'zod';

const sample = fileURLToPath(new URL('../../../../../fixtures/editions/sample', import.meta.url));

// The harness already validates the base C17 shape. CR-10 narrows these fields.
const reviewFields = z.object({
  confusable: z.array(z.strictObject({
    song_number: z.string().min(1),
    line_no: z.int().positive(),
  })),
  review: z.object({
    state: z.enum(['proposed', 'approved', 'disputed', 'rejected']),
    votes: z.array(z.object({
      reviewer: z.string().min(1),
      verdict: z.enum(['accept', 'reject']),
    })).max(2),
  }),
});

/** Shared checks for harness-parsed JSONL and new, schema-checked CSV proposals. */
export function validateLabels(labels: readonly Label[], edition: EditionManifest): void {
  // parseManifest guarantees contiguous 1-based line numbers (C16).
  const lengths = new Map(edition.songs.map(song => [song.song_number, song.lines.length]));
  const ids = new Set<string>();
  const queries = new Map<string, string>();

  for (const label of labels) {
    const { id, song_family, query } = label;
    const fail = (message: string): never => { throw new Error(`${id}: ${message}`); };
    if (ids.has(id)) fail('duplicate label id');
    ids.add(id);
    const key = JSON.stringify([song_family, query]);
    if (queries.has(key)) fail(`duplicate query in song family ${song_family} (also ${queries.get(key)})`);
    queries.set(key, id);
    if (song_family === '6' && label.split !== 'dev') fail('song family 6 must be in dev');
    if (label.edition_code !== edition.code) fail(`expected edition_code ${edition.code}`);
    if (label.edition_revision !== edition.revision) fail(`expected edition_revision ${edition.revision}`);

    const parsed = reviewFields.safeParse(label);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      throw new Error(`${id}: ${issue.path.join('.')}: ${issue.message}`);
    }
    const reviewers = new Set<string>();
    for (const { reviewer } of parsed.data.review.votes) {
      if (reviewer === label.annotator) fail('reviewer must not be the annotator');
      if (reviewers.has(reviewer)) fail(`duplicate reviewer ${reviewer}`);
      reviewers.add(reviewer);
    }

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
    for (const { song_number, line_no } of parsed.data.confusable) {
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

export async function validateFile(path: string, editionDir = sample): Promise<Label[]> {
  const labels = await loadLabels(path);
  validateLabels(labels, await parseManifest(editionDir));
  if (isEvaluationPath(path) || isEvaluationPath(await realpath(path))) {
    for (const { id, review } of labels) {
      if (review.state !== 'approved' || review.votes.length !== 2) {
        throw new Error(`${id}: evaluation labels must be approved with two votes`);
      }
    }
  }
  return labels;
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { edition: { type: 'string' } } });
    if (positionals.length !== 1) throw new Error('Usage: pnpm labels:validate <jsonl> [--edition <dir>]');
    const labels = await validateFile(positionals[0]!, values.edition);
    console.log(`Validated ${labels.length} labels`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
