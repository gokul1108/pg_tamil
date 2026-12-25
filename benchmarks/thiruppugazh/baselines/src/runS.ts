import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import type { EditionManifest } from '@pg-tamil/importer/source';
import type { SearchSystem } from '@pg-tamil/harness/src/run.ts';

type Ranking = {
  status: 'ok' | 'no_confident_match';
  results: { song_number: string; line_no: number; score: number }[];
  songs: { song_number: string; supporting_line_nos: number[]; score: number }[];
};

/** Installs examples/sql/search.sql and fills its table. The passages are numbered from 1, in the order of the edition. */
export async function loadSqlSearch(db: pg.Pool, manifest: EditionManifest): Promise<void> {
  await db.query(await readFile(new URL('../../../../examples/sql/search.sql', import.meta.url), 'utf8'));
  const rows = manifest.songs.flatMap((song, i) => song.lines.filter(l => l.kind === 'lyric')
    .map(l => ({ passage_id: i + 1, line_no: l.line_no, line: l.text })));
  await db.query(`INSERT INTO lines (passage_id, line_no, line)
    SELECT * FROM jsonb_to_recordset($1::jsonb) AS l(passage_id bigint, line_no int, line text)`, [JSON.stringify(rows)]);
  await db.query('REFRESH MATERIALIZED VIEW word_counts');
  await db.query('VACUUM ANALYZE lines, word_counts');
}

/** The SQL example as a search system. One statement per search, and the application takes no part in it. */
export function runS(db: pg.Pool, manifest: EditionManifest): SearchSystem {
  const name = (passage: string) => manifest.songs[Number(passage) - 1]?.song_number ?? passage;
  return { name: 'S', async search(query) {
    const { rows } = await db.query<{ r: Ranking }>('SELECT search_ranking($1) AS r', [query]);
    const { status, results, songs } = rows[0]!.r;
    return {
      status, candidates: [],
      lines: results.map(r => ({ song_number: name(r.song_number), line_no: r.line_no, score: r.score })),
      songs: songs.map(s => ({ song_number: name(s.song_number), supporting_lines: s.supporting_line_nos, score: s.score })),
    };
  }};
}
