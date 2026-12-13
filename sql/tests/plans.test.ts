import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { openTestDb, seed, type MigratedDb } from './fixtures.ts';

let db: MigratedDb;
let editionId: string;

beforeAll(async () => {
  db = await openTestDb();
  ({ editionId } = await seed(db.client));
  // Vary the keys and distribute the 20,000 synthetic lines over 1,000 songs.
  await db.client.query(
    `WITH added AS (
       INSERT INTO songs (edition_id, song_number, title, source_ref, raw_import_text)
       SELECT $1, 'plan-' || i, 'synthetic', 'test', '' FROM generate_series(1, 1000) i
       RETURNING id
     ), lines AS (
       INSERT INTO song_lines (song_id, line_no, original_text)
       SELECT id, n, md5(id || '-' || n) FROM added CROSS JOIN generate_series(1, 20) n
       RETURNING id, original_text
     )
     INSERT INTO line_search
     SELECT id, 1, 1, original_text, original_text, original_text, original_text FROM lines`,
    [editionId],
  );
  await db.client.query('VACUUM ANALYZE line_search');
  await db.client.query('ANALYZE song_lines');
  await db.client.query('ANALYZE songs');
});

afterAll(async () => {
  await db?.close();
});

async function explain(sql: string, params: unknown[]) {
  const client = db.client;
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL enable_seqscan = off');
    const { rows } = await client.query<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`, params);
    return rows.map((row) => row['QUERY PLAN']).join('\n');
  } finally {
    await client.query('ROLLBACK');
  }
}

test('branch B uses line_compact_trgm', async () => {
  const sql = readFileSync(new URL('../candidates/b_compact.sql', import.meta.url), 'utf8');
  expect(await explain(sql, [['%muttY%'], 1, editionId])).toContain('line_compact_trgm');
});

test('branch C uses line_skeleton_gist for nearest-neighbor ordering', async () => {
  const sql = readFileSync(new URL('../candidates/c_skeleton.sql', import.meta.url), 'utf8');
  const plan = await explain(sql, [['mutai'], 1, editionId]);
  expect(plan).toContain('line_skeleton_gist');
  expect(plan).toContain('Order By');
});

test('whole-line equality uses line_normalized_eq', async () => {
  const sql = `SELECT line_id FROM line_search
               WHERE rules_version = $2 AND md5(normalized) = md5($1) AND normalized = $1`;
  expect(await explain(sql, ['முத்தை', 1])).toContain('line_normalized_eq');
});
