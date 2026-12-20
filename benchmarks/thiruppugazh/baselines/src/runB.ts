import type pg from 'pg';
import { localeGate } from '@pg-tamil/sql/db';
import { system } from './common.ts';

export function runB(db: pg.Pool, edition: number) {
  return system('B', db, edition, `
    SELECT s.song_number, l.line_no, ts_rank(to_tsvector('simple',l.original_text),q) AS score
    FROM songs s JOIN song_lines l ON l.song_id=s.id
    CROSS JOIN plainto_tsquery('simple',$1) q
    WHERE s.edition_id=$2 AND l.line_kind='lyric' AND to_tsvector('simple',l.original_text) @@ q
    ORDER BY score DESC, s.id, l.line_no LIMIT 100`);
}

export async function describeRunB(client: pg.ClientBase, queries: string[]) {
  const locale = await localeGate(client);
  const debug = [];
  for (const query of new Set(queries)) {
    const { rows } = await client.query("SELECT * FROM ts_debug('simple',$1)", [query]);
    debug.push({ query, tokens: rows });
  }
  return { locale, debug };
}
