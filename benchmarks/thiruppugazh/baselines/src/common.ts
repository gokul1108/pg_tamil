import type pg from 'pg';
import type { SearchSystem, SystemResult } from '@pg-tamil/harness/src/run.ts';

export function system(name: string, db: pg.Pool, editionId: number, sql: string,
  encode = (q: string) => q, threshold = 0): SearchSystem {
  return { name, async search(query) {
    const q = encode(query).trim();
    const rows = q ? (await db.query<SystemResult['lines'][number]>(sql, [q, editionId])).rows : [];
    const lines = rows.filter(row => row.score >= threshold);
    const songs = new Map<string, SystemResult['songs'][number]>();
    for (const { song_number, line_no, score } of lines) {
      const song = songs.get(song_number);
      if (song) song.supporting_lines.push(line_no);
      else songs.set(song_number, { song_number, score, supporting_lines: [line_no] });
    }
    return { status: lines.length ? 'ok' : 'no_confident_match',
      candidates: rows.map(({ song_number, line_no }) => ({ song_number, line_no })),
      lines, songs: [...songs.values()] };
  }};
}
