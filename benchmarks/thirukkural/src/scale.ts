import { withEdition } from '@pg-tamil/baselines/src/edition.ts';
import { loadSqlSearch } from '@pg-tamil/baselines/src/runS.ts';
import { table } from '@pg-tamil/harness/src/report.ts';
import { mulberry32 } from '@pg-tamil/harness/src/stats.ts';
import { loadKural } from './kural.ts';
import { extensionServer } from './measure.ts';

const LINES = 100_000;
const PER_KIND = 20;

/**
 * Times examples/sql/search.sql on made-up lines of four words from the Thirukkural, two lines to a passage.
 * Only `different` of the lines differ. The others repeat them, as a refrain does.
 */
async function scale(different: number): Promise<string[][]> {
  const manifest = await loadKural();
  const words = [...new Set(manifest.songs.flatMap(s => s.lines.flatMap(l => l.text.split(' '))))].filter(w => w.length >= 4);
  const random = mulberry32(7);
  const pick = (from: readonly string[]) => from[Math.floor(random() * from.length)]!;
  const own = Array.from({ length: different }, () => [pick(words), pick(words), pick(words), pick(words)].join(' '));
  const lines = Array.from({ length: LINES }, (_, i) => own[i] ?? pick(own));
  return withEdition({ ...manifest, songs: manifest.songs.slice(0, 1) }, [], async ({ pool }) => {
    await loadSqlSearch(pool, manifest);
    await pool.query('TRUNCATE lines RESTART IDENTITY');
    await pool.query('INSERT INTO lines (passage_id, line_no, line) SELECT (n + 1) / 2, 2 - n % 2, line FROM unnest($1::text[]) WITH ORDINALITY AS t(line, n)', [lines]);
    await pool.query('REFRESH MATERIALIZED VIEW word_counts');
    await pool.query('VACUUM ANALYZE lines, word_counts');
    const picked = Array.from({ length: PER_KIND }, (_, i) => 2 * Math.floor(i * LINES / 2 / PER_KIND));
    const { rows } = await pool.query<{ roman: string }>(
      "SELECT keys ->> 'roman_key' AS roman FROM lines WHERE id = ANY($1) ORDER BY id", [picked.map(i => i + 1)]);
    const roman = rows.map(r => r.roman);
    const kinds: Record<string, string[]> = {
      'Tamil, one word': picked.map(i => lines[i]!.split(' ')[0]!),
      'Tamil, one line': picked.map(i => lines[i]!),
      'Tamil, both lines': picked.map(i => `${lines[i]} ${lines[i + 1]}`),
      'Tanglish, two words': roman.map(r => r.split(' ').slice(0, 2).join(' ')),
      'Tanglish, one line': roman,
    };
    const out: string[][] = [];
    for (const [kind, queries] of Object.entries(kinds)) {
      const ms: number[] = [];
      for (const query of queries) {
        const start = performance.now();
        await pool.query('SELECT search_ranking($1)', [query]);
        ms.push(performance.now() - start);
      }
      ms.sort((a, b) => a - b);
      out.push([kind, ms[PER_KIND / 2]!.toFixed(0), ms.at(-1)!.toFixed(0)]);
    }
    return out;
  }, extensionServer());
}

if (import.meta.main) {
  if (!extensionServer()) throw new Error('Set PG_TAMIL_PGRX_URL to a server with the extension.');
  for (const different of [LINES, 10]) {
    console.log(`${LINES} lines, ${different} of them different\n${table(['Query', 'Median ms', 'Slowest ms'], await scale(different))}\n`);
  }
}
