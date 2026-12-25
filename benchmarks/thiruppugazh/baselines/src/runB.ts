import type pg from 'pg';
import { localeGate } from '@pg-tamil/sql/db';
import { best, system } from './common.ts';

const { lines, pairs } = best(source => `
    SELECT s.id, s.song_number, l.line_no, ts_rank(to_tsvector('simple',l.original_text),q) AS score
    FROM songs s JOIN ${source} l ON l.song_id=s.id
    CROSS JOIN plainto_tsquery('simple',$1) q
    WHERE s.edition_id=$2 AND to_tsvector('simple',l.original_text) @@ q`);

export function runB(db: pg.Pool, edition: number) {
  return system('B', db, edition, { lines, pairs });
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
