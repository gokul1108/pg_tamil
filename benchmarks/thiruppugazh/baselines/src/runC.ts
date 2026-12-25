import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { LINES, PAIRS, system } from './common.ts';
import { transliterate } from './naiveTranslit.ts';

/** The comparison runs in a fresh disposable database with one edition. */
export async function buildIndex(db: pg.Pool, edition: number) {
  await db.query(await readFile(new URL('../sql/baseline_c.sql', import.meta.url), 'utf8'));
  for (const [table, source] of [['baseline_c', LINES], ['baseline_c_pair', PAIRS]]) {
    const { rows } = await db.query<{id: string; original_text: string}>(`
      SELECT l.id, l.original_text FROM ${source} l JOIN songs s ON s.id=l.song_id WHERE s.edition_id=$1`, [edition]);
    await db.query(`INSERT INTO ${table} SELECT * FROM unnest($1::bigint[], $2::text[])`,
      [rows.map(r => r.id), rows.map(r => transliterate(r.original_text))]);
    await db.query(`ANALYZE ${table}`);
  }
}

const search = (table: string) => `
    WITH nearest AS (
      SELECT b.line_id, s.song_number, l.line_no, $1 <<-> b.roman AS distance
      FROM ${table} b JOIN song_lines l ON l.id=b.line_id JOIN songs s ON s.id=l.song_id
      WHERE s.edition_id=$2 AND l.line_kind='lyric'
      ORDER BY $1 <<-> b.roman FETCH FIRST 100 ROWS WITH TIES
    )
    SELECT song_number, line_no, (1-distance)*10000 AS score FROM nearest
    ORDER BY distance, line_id LIMIT 100`;

export function runC(db: pg.Pool, edition: number) {
  return system('C', db, edition, { lines: search('baseline_c'), pairs: search('baseline_c_pair') },
    { encode: transliterate, threshold: 5000 });
}
