import type pg from 'pg';
import { system } from './common.ts';

export function runA(db: pg.Pool, edition: number) {
  return system('A', db, edition, `
    WITH normalized AS (
      SELECT s.id, s.song_number, l.line_no, normalize(l.original_text, NFC) AS txt,
             normalize($1, NFC) AS q
      FROM songs s JOIN song_lines l ON l.song_id=s.id
      WHERE s.edition_id=$2 AND l.line_kind='lyric'
    )
    SELECT song_number, line_no, CASE WHEN strpos(txt,q)>0 THEN 10000 ELSE 9000 END AS score
    FROM normalized WHERE strpos(txt,q)>0 OR strpos(replace(txt,' ',''),replace(q,' ',''))>0
    ORDER BY score DESC, id, line_no LIMIT 100`);
}
