import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type pg from 'pg';
import { parseManifest } from '@pg-tamil/importer/source';
import type { SearchSystem } from '@pg-tamil/harness/src/run.ts';
import { withEdition } from '../src/edition.ts';
import { loadSqlSearch, runS } from '../src/runS.ts';

const fixture = (path: string) => fileURLToPath(new URL(`../../../../fixtures/${path}`, import.meta.url));
const server = process.env.PG_TAMIL_PGRX_URL;

// The `pgrx` CI job sets the URL. Locally: scripts in docs/gates/G6.md.
describe.skipIf(!server)('examples/sql/search.sql', () => {
  let pool: pg.Pool;
  let sql: SearchSystem;
  let app: SearchSystem;
  let finish: () => void;
  let closed: Promise<void>;
  beforeAll(async () => {
    const manifest = await parseManifest(fixture('editions/sample'));
    await new Promise<void>((ready, fail) => {
      closed = withEdition(manifest, ['D'], async ctx => {
        pool = ctx.pool;
        app = ctx.systems[0]!;
        await loadSqlSearch(pool, manifest);
        sql = runS(pool, manifest);
        ready();
        await new Promise<void>(done => { finish = done; });
      }, server);
      closed.catch(fail);
    });
  }, 60_000);
  afterAll(async () => { finish?.(); await closed; });

  test('finds a line from Tanglish, exact Tamil and joined words', async () => {
    const scores = { 'muthai tharu pathi': 6873, 'பத்தித் திருநகை': 9999, 'முத்தைத்தருபத்தித்திருநகை': 8999 };
    for (const [query, score] of Object.entries(scores)) {
      expect((await sql.search(query)).lines[0], query).toEqual({ song_number: '6', line_no: 1, score });
    }
  });

  test('finds a passage that runs over two lines', async () => {
    expect(await sql.search('முத்தை சரவண')).toMatchObject({
      status: 'ok', lines: [], songs: [{ song_number: '6', supporting_lines: [1, 2], score: 7000 }],
    });
  });

  test('gives no answer to a word that every passage has', async () => {
    expect((await sql.search('பெருமாளே')).status).toBe('no_confident_match');
  });

  test('the two table functions return what the ranking says', async () => {
    const { rows: lines } = await pool.query("SELECT * FROM search_lines('muthai tharu pathi')");
    expect(lines).toEqual([expect.objectContaining({
      passage_id: '1', line_no: 1, line: 'முத்தைத்தரு பத்தித் திருநகை', score: 6873 })]);
    const { rows: passages } = await pool.query("SELECT * FROM search_passages('முத்தை சரவண')");
    expect(passages).toEqual([{ passage_id: '1', line_nos: [1, 2], score: 7000 }]);
  });

  test('new lines are found at once and counted after a refresh', async () => {
    const total = async () => (await pool.query('SELECT max(passages_total) AS n FROM word_counts')).rows[0].n;
    await pool.query("INSERT INTO lines (passage_id, line_no, line) VALUES (900, 1, 'கற்றதனால் ஆய பயனென்கொல்')");
    try {
      expect((await sql.search('katrathanaal aaya payanenkol')).lines[0]).toMatchObject({ song_number: '900' });
      expect(await total()).toBe(5);
      await pool.query('REFRESH MATERIALIZED VIEW CONCURRENTLY word_counts');
      expect(await total()).toBe(6);
    } finally {
      await pool.query('DELETE FROM lines WHERE passage_id = 900');
      await pool.query('REFRESH MATERIALIZED VIEW word_counts');
    }
  });

  test('the exact letters win over many lines that only sound the same', async () => {
    await pool.query(`INSERT INTO lines (passage_id, line_no, line)
      SELECT 900 + n, 1, CASE n WHEN 60 THEN 'பள்ளி வாசல்' ELSE 'பல்லி வாசல்' END FROM generate_series(0, 60) n ORDER BY n`);
    try {
      expect((await sql.search('பள்ளிவாசல்')).lines[0]).toEqual({ song_number: '960', line_no: 1, score: 8999 });
    } finally {
      await pool.query('DELETE FROM lines WHERE passage_id >= 900');
    }
  });

  test('refuses passage numbers that the ranking cannot take, before they break a search', async () => {
    const add = (passage: string) =>
      pool.query("INSERT INTO lines (passage_id, line_no, line) VALUES ($1, 1, 'முருகன்')", [passage]);
    try {
      for (const passage of ['9007199254740992', '-9007199254740992']) {
        await expect(add(passage), passage).rejects.toThrow(/violates check constraint/);
      }
      await add('9007199254740991');
      expect((await sql.search('முருகன்')).status).toBe('ok');
    } finally {
      await pool.query('DELETE FROM lines WHERE passage_id >= 900');
    }
  });

  test('always searches its own table, whatever the session sets', async () => {
    const c = await pool.connect();
    const found = async () => (await c.query("SELECT line_no FROM public.search_lines('muthai tharu pathi')")).rows;
    try {
      await c.query('BEGIN');
      await c.query('CREATE TEMP TABLE lines (LIKE public.lines INCLUDING ALL)');
      await c.query('CREATE TEMP TABLE word_counts AS SELECT * FROM public.word_counts LIMIT 0');
      expect(await found(), 'temporary tables of the same name').toEqual([{ line_no: 1 }]);
      await c.query('SET LOCAL search_path = pg_catalog');
      expect(await found(), 'another search_path').toEqual([{ line_no: 1 }]);
      expect((await c.query("SELECT line_nos FROM public.search_passages('முத்தை சரவண')")).rows).toEqual([{ line_nos: [1, 2] }]);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });

  test('answers every fixture query like the application', async () => {
    const files = ['search/plan-table.jsonl', 'queries/v1.jsonl'];
    const rows = await Promise.all(files.map(async f => (await readFile(fixture(f), 'utf8')).trim().split('\n')));
    const queries = [...new Set(rows.flat().map(l => JSON.parse(l).query as string))];
    const answer = async (system: SearchSystem, query: string) => {
      try {
        const { status, lines, songs } = await system.search(query);
        return { status, lines, songs };
      } catch (error) {
        return { error: /EmptyQuery|QueryTooLong/.exec((error as Error).message)?.[0] ?? error };
      }
    };
    const different = [];
    for (const query of queries) {
      const [a, b] = [await answer(app, query), await answer(sql, query)];
      if (JSON.stringify(a) !== JSON.stringify(b)) different.push({ query, app: a, sql: b });
    }
    expect(queries.length).toBeGreaterThan(50);
    expect(different).toEqual([]);
  });
});
