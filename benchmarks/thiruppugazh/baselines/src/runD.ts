import { searchEdition } from '@pg-tamil/lib/search/search';
import type { Pool } from '@pg-tamil/lib/db/client';
import type { SearchSystem } from '@pg-tamil/harness/src/run.ts';

/** The production search service. Suggestions are not confident answers, so they are left out. */
export function runD(pool: Pool, id: number, edition: string): SearchSystem {
  return { name: 'D', async search(query) {
    const { response, candidates } = await searchEdition(query, { pool, id, edition });
    return {
      status: response.status, candidates,
      lines: response.results.map(({ song_number, line_no, score }) => ({ song_number, line_no, score })),
      songs: response.songs.map(({ song_number, supporting_line_nos, score }) =>
        ({ song_number, supporting_lines: supporting_line_nos, score })),
    };
  }};
}
