import type pg from 'pg';
import { best, system } from './common.ts';

const { lines, pairs } = best(source => `
    SELECT id, song_number, line_no, CASE WHEN strpos(txt,q)>0 THEN 10000 ELSE 9000 END AS score
    FROM (
      SELECT s.id, s.song_number, l.line_no, normalize(l.original_text, NFC) AS txt,
             normalize($1, NFC) AS q
      FROM songs s JOIN ${source} l ON l.song_id=s.id
      WHERE s.edition_id=$2
    ) normalized
    WHERE strpos(txt,q)>0 OR strpos(replace(txt,' ',''),replace(q,' ',''))>0`);

export function runA(db: pg.Pool, edition: number) {
  return system('A', db, edition, { lines, pairs });
}
