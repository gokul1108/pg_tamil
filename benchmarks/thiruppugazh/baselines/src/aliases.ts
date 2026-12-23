/**
 * The frozen aliases of a final run (phases.md Q.6 step 3).
 *
 * `pnpm aliases:freeze` copies the approved aliases of one edition from the
 * application database into a file. A final run loads that file into its
 * disposable database, so it answers as production does. The file names lines by
 * song and line number and carries their hash, never their text.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';
import { InvalidAlias, proposeAlias, setAliasState } from '@pg-tamil/lib/db/aliases';
import { getPool, safeId, type Pool } from '@pg-tamil/lib/db/client';
import { BUNDLE_SHA256, RULES_VERSION } from '@pg-tamil/lib/core';
import { DEFAULT_LABELS_DIR, loadSplit, songFamilies } from '@pg-tamil/harness/src/labels.ts';

const FrozenAliasSchema = z.strictObject({
  /** The ID in the application database. Ranking breaks ties by it, so records keep this order. */
  id: z.number().int().positive(),
  song_number: z.string().min(1),
  line_no: z.number().int().positive(),
  line_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  span_start_byte: z.number().int().nonnegative(),
  span_end_byte: z.number().int().positive(),
  alias_text: z.string().min(1),
});
export type FrozenAlias = z.infer<typeof FrozenAliasSchema>;

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export const aliasesPath = (dir: string = DEFAULT_LABELS_DIR) => join(dir, 'aliases.jsonl');

/**
 * The approved aliases of `manifest`'s edition, in ID order. Refuses one that
 * Branch E (e_alias.sql) would not return, one whose line is not the edition's,
 * and one outside `devFamilies`.
 */
export async function exportAliases(pool: Pool, manifest: EditionManifest, devFamilies: ReadonlySet<string>): Promise<FrozenAlias[]> {
  const edition = await pool.query('SELECT 1 FROM editions WHERE code=$1 AND revision=$2', [manifest.code, manifest.revision]);
  if (!edition.rowCount) throw new Error(`edition ${manifest.code}, revision ${manifest.revision} is not in this database`);
  const rules = await pool.query<{ bundle_sha256: string }>('SELECT bundle_sha256 FROM rules_versions WHERE version=$1', [RULES_VERSION]);
  if (rules.rows[0]?.bundle_sha256 !== BUNDLE_SHA256) throw new Error('this database was built with other search rules');
  const { rows } = await pool.query<Omit<FrozenAlias, 'id'> & { id: string; current: boolean; served: boolean }>(`
    SELECT a.id, s.song_number, l.line_no, a.line_sha256, a.span_start_byte, a.span_end_byte, a.alias_text,
           a.line_sha256 = encode(sha256(convert_to(l.original_text, 'UTF8')), 'hex') AS current,
           l.line_kind = 'lyric'
             AND EXISTS (SELECT FROM alias_search x WHERE x.alias_id=a.id AND x.rules_version=$3)
             AND EXISTS (SELECT FROM line_search k WHERE k.line_id=l.id AND k.rules_version=$3 AND k.source_revision=s.revision) AS served
    FROM line_aliases a JOIN song_lines l ON l.id=a.line_id JOIN songs s ON s.id=l.song_id JOIN editions e ON e.id=s.edition_id
    WHERE a.review_state='approved' AND e.code=$1 AND e.revision=$2 ORDER BY a.id`, [manifest.code, manifest.revision, RULES_VERSION]);
  const lines = new Map(manifest.songs.map((song) => [song.song_number, song.lines]));
  return rows.map(({ id, current, served, ...alias }) => {
    const fail = (why: string): never => { throw new Error(`alias ${id}: ${why}`); };
    if (!devFamilies.has(alias.song_number)) fail(`song ${alias.song_number} is not in a dev song family`);
    if (!current) fail('its line changed after approval, so disable it first');
    if (!served) fail('production does not serve it, so rebuild the search keys first');
    const text = lines.get(alias.song_number)?.find((line) => line.line_no === alias.line_no)?.text;
    if (text === undefined || sha256(text) !== alias.line_sha256) fail('its line differs from the edition');
    return { id: safeId(id), ...alias };
  });
}

/** Writes the frozen file and returns its SHA-256. Never overwrites. */
export async function writeAliases(path: string, aliases: readonly FrozenAlias[]): Promise<string> {
  const text = aliases.map((alias) => JSON.stringify(alias) + '\n').join('');
  await writeFile(path, text, { flag: 'wx' });
  return sha256(text);
}

export async function readAliases(path: string): Promise<{ aliases: FrozenAlias[]; sha256: string }> {
  const bytes = await readFile(path);
  const rows = bytes.toString('utf8').split('\n');
  const aliases: FrozenAlias[] = [];
  for (const [i, row] of rows.entries()) {
    if (row === '' && i === rows.length - 1) break;
    const fail = (why: string): never => { throw new Error(`${path}: line ${i + 1}: ${why}`); };
    let json: unknown;
    // The parser's own message would repeat part of the line.
    try { json = JSON.parse(row); } catch { fail('invalid JSON'); }
    const parsed = FrozenAliasSchema.safeParse(json);
    if (!parsed.success) return fail(parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; '));
    if (parsed.data.id <= (aliases.at(-1)?.id ?? 0)) fail('IDs must increase');
    aliases.push(parsed.data);
  }
  return { aliases, sha256: sha256(bytes) };
}

/** Approves the frozen aliases on a freshly imported edition, through the application's own code. */
export async function loadAliases(pool: Pool, editionId: number, aliases: readonly FrozenAlias[]): Promise<void> {
  for (const alias of aliases) {
    const fail = (why: string): never => { throw new Error(`alias ${alias.id}: ${why}`); };
    const { rows } = await pool.query<{ id: string; line_sha256: string }>(`
      SELECT l.id, encode(sha256(convert_to(l.original_text, 'UTF8')), 'hex') AS line_sha256
      FROM song_lines l JOIN songs s ON s.id=l.song_id
      WHERE s.edition_id=$1 AND s.song_number=$2 AND l.line_no=$3`, [editionId, alias.song_number, alias.line_no]);
    const line = rows[0] ?? fail(`${alias.song_number}, line ${alias.line_no} is not in the edition`);
    if (line.line_sha256 !== alias.line_sha256) fail('its line differs from the edition');
    try {
      const id = await proposeAlias(pool, {
        lineId: safeId(line.id), spanStartByte: alias.span_start_byte, spanEndByte: alias.span_end_byte,
        aliasText: alias.alias_text, provenance: `frozen alias ${alias.id}`,
      });
      await setAliasState(pool, id, 'approved');
    } catch (error) {
      if (error instanceof InvalidAlias) fail('not a valid alias for its line');
      throw error;
    }
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { edition: { type: 'string' } } });
    if (!values.edition) throw new Error('Usage: pnpm aliases:freeze --edition <dir>');
    const manifest = await parseManifest(values.edition);
    const families = songFamilies(await loadSplit('dev'));
    const pool = getPool('reader');
    try {
      const aliases = await exportAliases(pool, manifest, families);
      const hash = await writeAliases(aliasesPath(), aliases);
      console.log(`Aliases written to ${aliasesPath()}: ${aliases.length}. Record this line in specs/changes.md:\n\nalias freeze: ${hash}`);
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
