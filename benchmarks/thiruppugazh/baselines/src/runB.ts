import type pg from 'pg';
import { localeGate } from '@pg-tamil/sql/db';
import { LINES, PAIRS, system } from './common.ts';

const search = (source: string) => `
    SELECT s.song_number, l.line_no, ts_rank(to_tsvector('simple',l.original_text),q) AS score
    FROM songs s JOIN ${source} l ON l.song_id=s.id
    CROSS JOIN plainto_tsquery('simple',$1) q
    WHERE s.edition_id=$2 AND to_tsvector('simple',l.original_text) @@ q
    ORDER BY score DESC, s.id, l.line_no LIMIT 100`;

export function runB(db: pg.Pool, edition: number) {
  return system('B', db, edition, { lines: search(LINES), pairs: search(PAIRS) });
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
