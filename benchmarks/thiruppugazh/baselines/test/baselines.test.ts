import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import pg from 'pg';
import { importEdition } from '@pg-tamil/importer/source';
import { testDatabase, migrate, withClient } from '@pg-tamil/sql/db';
import { runA } from '../src/runA.ts';
import { runB, describeRunB } from '../src/runB.ts';
import { buildIndex, runC } from '../src/runC.ts';

const dir = fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url));
let db: Awaited<ReturnType<typeof testDatabase>>;
let pool: pg.Pool;
let id: number;
beforeAll(async () => {
  db = await testDatabase();
  await withClient(db.url, migrate);
  pool = new pg.Pool({ connectionString: db.url });
  const client = await pool.connect();
  try { id = (await importEdition(client, dir)).editionId; } finally { client.release(); }
  await buildIndex(pool, id);
});
afterAll(async () => { await pool?.end(); await db?.drop(); });

test('A finds a literal and a compact opening', async () => {
  for (const q of ['பத்தித் திருநகை', 'பத்தித்திருநகை']) {
    expect((await runA(pool, id).search(q)).lines[0]).toMatchObject({ song_number: '6', line_no: 1 });
  }
});
test('A composes decomposed vowel signs', async () => {
  await pool.query(`INSERT INTO song_lines (song_id,line_no,original_text)
    SELECT id, 77, 'கொடு' FROM songs WHERE song_number='6'`);
  expect((await runA(pool, id).search('கொ'.normalize('NFD') + 'டு')).lines[0]?.line_no).toBe(77);
});
test('B reports the locale gate and tokenization for missed queries', async () => {
  const result = await runB(pool, id).search('no_such_query');
  expect(result.status).toBe('no_confident_match');
  const info = await withClient(db.url, c => describeRunB(c, ['no_such_query']));
  expect(info.locale.pass).toBe(true);
  expect(info.debug[0]?.tokens.length).toBeGreaterThan(0);
});
test('C uses its own romanization and keeps candidates below threshold', async () => {
  const system = runC(pool, id);
  expect((await system.search('muthai tharu pathi')).candidates.length).toBeGreaterThan(0);
  const noise = await system.search('qqqqqqqq');
  expect(noise.candidates.length).toBeGreaterThan(0);
  expect(noise.status).toBe('no_confident_match');
});

test('an isolated sample report is reproducible and refuses held-out labels', async () => {
  const { baselineReport } = await import('../src/cli.ts');
  const label = {
    id: 'synthetic-1', category: 'tanglish', query: 'muthai tharu pathi', split: 'dev',
    song_family: '6', edition_code: 'pilot-edition', edition_revision: '2026-12-01',
    accept: [{ song_number: '6', line_no: 1, spans: [] }], accept_song: null, confusable: [],
    annotator: 'fixture', review: { state: 'proposed', votes: [] }, alias_served: false,
  } satisfies import('@pg-tamil/harness/src/labels.ts').Label;
  const report = await baselineReport(dir, [label]);
  expect(report).toContain('Systems: A, B, C');
  for (const field of ['manifest_sha256', 'songs_sha256', 'labels_sha256']) {
    expect(report).toContain(field);
  }
  expect(report).toContain('muthai tharu pathi');
  expect(await baselineReport(dir, [label])).toEqual(report);
  await expect(baselineReport(dir, [{ ...label, split: 'test' }])).rejects.toThrow('development');
});
