import type { PoolClient } from './client.ts';
import { lineKeys, songTerms, RULES_VERSION, type LineKeys, type Result } from '@pg-tamil/wasm';

export type SongLine = { line_no: number; kind: string; text: string };
export interface PreparedSong {
  lines: (LineKeys & { line_no: number; text: string })[];
  terms: string[];
}

export function analysisValue<T>(result: Result<T>): T {
  if (!result.ok) throw Object.assign(new Error(result.error.code), result.error);
  return result.value;
}

/** C9 runs on lyrics only, before a database connection is checked out. */
export function prepareSong(lines: readonly SongLine[]): PreparedSong {
  const lyrics = lines.filter(l => l.kind === 'lyric');
  return {
    lines: lyrics.map(({ line_no, text }) => ({
      line_no, text, ...analysisValue(lineKeys(text, RULES_VERSION)),
    })),
    terms: analysisValue(songTerms(lyrics.map(l => l.text), RULES_VERSION)),
  };
}

/** The caller holds the song lock and has already applied any source changes. */
export async function writeDerived(
  c: PoolClient, songId: number, prepared: PreparedSong, revision: number,
): Promise<void> {
  // Deleted lines cascade. Remove keys for rows whose kind changed.
  await c.query(
    `DELETE FROM line_search k USING song_lines l
     WHERE k.line_id = l.id AND k.rules_version = $1 AND l.song_id = $2 AND l.line_kind <> 'lyric'`,
    [RULES_VERSION, songId],
  );
  // Match the locked source to the exact text that produced each key. This
  // also protects an import of an old manifest after a line has been edited.
  const { rows } = await c.query<{ expected: number; written: number }>(
    `WITH lyrics AS (
       SELECT id, line_no, original_text FROM song_lines WHERE song_id=$1 AND line_kind='lyric'
     ), written AS (
       INSERT INTO line_search (line_id, rules_version, source_revision, normalized, compact_ascii, roman_key, roman_skeleton)
       SELECT l.id, $2, $3, k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton
       FROM lyrics l JOIN jsonb_to_recordset($4::jsonb) AS k(
         line_no int, text text, normalized text, compact_ascii text, roman_key text, roman_skeleton text
       ) ON l.line_no=k.line_no AND l.original_text=k.text
       ON CONFLICT (line_id, rules_version) DO UPDATE SET
         source_revision=EXCLUDED.source_revision, normalized=EXCLUDED.normalized,
         compact_ascii=EXCLUDED.compact_ascii, roman_key=EXCLUDED.roman_key, roman_skeleton=EXCLUDED.roman_skeleton
       RETURNING line_id
     )
     SELECT (SELECT count(*)::int FROM lyrics) AS expected, count(*)::int AS written FROM written`,
    [songId, RULES_VERSION, revision, JSON.stringify(prepared.lines)],
  );
  if (rows[0]!.expected !== rows[0]!.written || rows[0]!.written !== prepared.lines.length) {
    throw new Error('RevisionConflict');
  }
  await c.query(
    `INSERT INTO song_search (song_id, rules_version, source_revision, terms) VALUES ($1, $2, $3, $4)
     ON CONFLICT (song_id, rules_version) DO UPDATE SET source_revision=EXCLUDED.source_revision, terms=EXCLUDED.terms`,
    [songId, RULES_VERSION, revision, prepared.terms],
  );
}
