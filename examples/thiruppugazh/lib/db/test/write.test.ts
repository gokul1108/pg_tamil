import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { BUNDLE_SHA256 } from '@pg-tamil/wasm';
import { importEdition } from '../../../importer/src/import.ts';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { withTransaction } from '../client.ts';
import { blockTermStats, openDatabase, other, sample, unblockTermStats } from './database.ts';

let db: Awaited<ReturnType<typeof openDatabase>>;
beforeAll(async () => { db = await openDatabase(); }, 60_000);
beforeEach(async () => {
  await db.pool.query('TRUNCATE editions, rules_versions CASCADE');
});
afterAll(async () => db?.close());

test('import derives the opening keys and excludes headings', async () => {
  const r = await importEditionWithKeys(db.pool, sample);
  expect(r).toMatchObject({ status: 'imported', songs: 5, lines: 11 });
  const { rows } = await db.pool.query(
    `SELECT s.song_number, l.line_no, l.line_kind, k.* FROM line_search k
     JOIN song_lines l ON k.line_id = l.id JOIN songs s ON l.song_id = s.id`);
  expect(rows).toHaveLength(10);
  expect(rows.every(row => row.line_kind === 'lyric' && row.source_revision === 1)).toBe(true);
  expect(rows.find(row => row.song_number === '6' && row.line_no === 1)).toMatchObject({
    normalized: 'முத்தைத்தரு பத்தித் திருநகை', compact_ascii: 'muttYttarupattittirunakY',
    roman_key: 'muththaiththaru paththith thirunagai', roman_skeleton: 'mutaitarupatitirunakai',
  });
  expect((await importEditionWithKeys(db.pool, sample))).toEqual({ ...r, status: 'unchanged' });
  await importEditionWithKeys(db.pool, other);
  expect((await db.pool.query('SELECT * FROM line_search')).rowCount).toBe(11);
  expect((await db.pool.query('SELECT * FROM song_search')).rowCount).toBe(6);
});

test('rules version registered with profile literature and mismatched hash fails atomically', async () => {
  await importEditionWithKeys(db.pool, sample);
  const result = await db.pool.query('SELECT * FROM rules_versions');
  expect(result.rows).toEqual([expect.objectContaining({
    version: 1, profile: 'literature', bundle_sha256: BUNDLE_SHA256, status: 'active', activated_at: expect.any(Date),
  })]);
  await db.pool.query("UPDATE rules_versions SET bundle_sha256 = repeat('0', 64)");
  await expect(importEditionWithKeys(db.pool, other)).rejects.toThrow('RulesBundleMismatch');
  expect((await db.pool.query('SELECT * FROM editions')).rowCount).toBe(1);
});

test('analysis error in a later song aborts before pool checkout', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pgtamil-write-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await cp(sample, dir, { recursive: true });
  const lines = Array.from({ length: 17 }, (_, i) => ({
    line_no: i + 1, stanza_no: null, text: 'a'.repeat(4096), kind: 'lyric', synthetic: true,
  }));
  await writeFile(join(dir, 'songs/S2.json'), JSON.stringify({ raw_text: '', lines }));
  const connect = vi.spyOn(db.pool, 'connect');
  try {
    await expect(importEditionWithKeys(db.pool, dir)).rejects.toThrow('InputTooLarge');
    expect(connect).not.toHaveBeenCalled();
  } finally { connect.mockRestore(); }
  expect((await db.pool.query('SELECT * FROM editions')).rowCount).toBe(0);
});

test('withTransaction rolls back all statements and releases the connection', async () => {
  await expect(withTransaction(db.pool, async c => {
    await c.query("INSERT INTO rules_versions VALUES (1,'literature','hash','active',now())");
    throw new Error('stop');
  })).rejects.toThrow('stop');
  expect(db.pool.idleCount).toBe(db.pool.totalCount);
  expect((await db.pool.query('SELECT * FROM rules_versions')).rowCount).toBe(0);
});

test('derived write failure rolls back rules, sources and derived rows', async () => {
  await db.pool.query("ALTER TABLE song_search ADD CONSTRAINT fail CHECK (NOT ('பள்ளி' = ANY(terms)))");
  try {
    await expect(importEditionWithKeys(db.pool, sample)).rejects.toMatchObject({ code: '23514' });
    for (const table of ['editions', 'songs', 'song_lines', 'rules_versions', 'line_search', 'song_search']) {
      expect((await db.pool.query('SELECT * FROM ' + table)).rowCount).toBe(0);
    }
  } finally { await db.pool.query('ALTER TABLE song_search DROP CONSTRAINT fail'); }
});

test('source-only entry loads without WASM and can be upgraded with derived keys', async () => {
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { registerHooks } from 'node:module';
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === '@pg-tamil/wasm' || spec.includes('importWithKeys')) throw Error('Unexpected search import');
      return next(spec, ctx);
    }});
    await import('@pg-tamil/importer/source');
  `], { cwd: new URL('../../../importer/', import.meta.url) });
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { importEditionWithKeys } from '@pg-tamil/importer/with-keys';
    if (typeof importEditionWithKeys !== 'function') throw Error('Missing keyed importer');
  `], { cwd: new URL('../../../importer/', import.meta.url) });
  const client = await db.pool.connect();
  try { await importEdition(client, sample); } finally { client.release(); }
  expect((await db.pool.query('SELECT * FROM line_search')).rowCount).toBe(0);
  expect((await importEditionWithKeys(db.pool, sample)).status).toBe('unchanged');
  expect((await db.pool.query('SELECT * FROM line_search')).rowCount).toBe(10);
});

test('an import is undone when the statistics cannot be built', async () => {
  onTestFinished(() => unblockTermStats(db.pool));
  await blockTermStats(db.pool);
  await expect(importEditionWithKeys(db.pool, sample)).rejects.toThrow('no statistics');
  for (const table of ['editions', 'songs', 'line_search', 'corpus_stats']) {
    expect((await db.pool.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0);
  }
  await unblockTermStats(db.pool);
  expect(await importEditionWithKeys(db.pool, sample)).toMatchObject({ status: 'imported', songs: 5 });
});
