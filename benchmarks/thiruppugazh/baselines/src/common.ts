import type pg from 'pg';
import type { SearchSystem, SystemResult } from '@pg-tamil/harness/src/run.ts';

/** Every lyric line. Goes into a FROM clause. */
export const LINES = "(SELECT id, song_id, line_no, original_text FROM song_lines WHERE line_kind='lyric')";

/** Every two neighbouring lyric lines of a song, joined with a space. Goes into a FROM clause. */
export const PAIRS = `(SELECT a.id, a.song_id, a.line_no, a.original_text || ' ' || b.original_text AS original_text
  FROM song_lines a JOIN song_lines b ON b.song_id=a.song_id AND b.line_no=a.line_no+1
  WHERE a.line_kind='lyric' AND b.line_kind='lyric')`;

/**
 * The best 100 lines, and the best 100 pairs that score higher than every single line of their song.
 * `scored` finds all matches in LINES or PAIRS and gives `id` (of the song), `song_number`, `line_no` and `score`.
 */
export function best(scored: (source: string) => string) {
  const first = (from: string) => `SELECT song_number, line_no, score FROM ${from} ORDER BY score DESC, id, line_no LIMIT 100`;
  return {
    lines: first(`(${scored(LINES)}) line`),
    pairs: first(`(${scored(PAIRS)}) pair WHERE score > ALL (SELECT score FROM (${scored(LINES)}) line WHERE line.id=pair.id)`),
  };
}

type Hit = SystemResult['lines'][number];
interface Options { encode?: (q: string) => string; threshold?: number }

/**
 * A baseline searches single lines with `lines`, and pairs of neighbouring lines with `pairs`, as pg_tamil
 * does (CR-19). Both take the query and the edition. A pair is reported by its first line and answers only
 * for the song. `pairs` leaves out a pair that fits no better than some single line of its song.
 */
export function system(name: string, db: pg.Pool, editionId: number, sql: { lines: string; pairs: string },
  { encode = q => q, threshold = 0 }: Options = {}): SearchSystem {
  const run = async (text: string, q: string) => (await db.query<Hit>(text, [q, editionId])).rows;
  return { name, async search(query) {
    const q = encode(query).trim();
    const [rows, pairRows] = q ? await Promise.all([run(sql.lines, q), run(sql.pairs, q)]) : [[], []];
    const lines = rows.filter(row => row.score >= threshold);
    const pairs = pairRows.filter(row => row.score >= threshold);
    const songs = new Map<string, SystemResult['songs'][number]>();
    for (const { song_number, line_no, score } of lines) {
      const song = songs.get(song_number);
      if (song) song.supporting_lines.push(line_no);
      else songs.set(song_number, { song_number, score, supporting_lines: [line_no] });
    }
    for (const { song_number, line_no, score } of pairs) {
      const song = songs.get(song_number);
      if (song && song.score >= score) continue;
      const both = [line_no, line_no + 1];
      songs.set(song_number, { song_number, score,
        supporting_lines: [...both, ...(song?.supporting_lines ?? []).filter(l => !both.includes(l))] });
    }
    return { status: songs.size ? 'ok' : 'no_confident_match',
      candidates: rows.map(({ song_number, line_no }) => ({ song_number, line_no })),
      lines, songs: [...songs.values()].sort((a, b) => b.score - a.score) };
  }};
}
