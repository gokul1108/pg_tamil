import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { backfill } from '../backfill.ts';
import { editLine } from '../edit.ts';
import { loadTermStats } from '../stats.ts';
import { openDatabase, sample, other } from './database.ts';

let db: Awaited<ReturnType<typeof openDatabase>>;
let edition: number;
let song: number;
let line: number;
beforeAll(async () => { db = await openDatabase(); }, 60_000);
beforeEach(async () => {
  await db.pool.query('TRUNCATE editions CASCADE');
  edition = (await importEditionWithKeys(db.pool, sample)).editionId;
  const { rows } = await db.pool.query(
    "SELECT s.id AS song, l.id AS line FROM songs s JOIN song_lines l ON l.song_id=s.id WHERE song_number='6' AND line_no=1");
  song = Number(rows[0].song);
  line = Number(rows[0].line);
});
afterAll(async () => db?.close());

async function expectEditedKeys() {
  const result = await db.pool.query(
    'SELECT normalized, roman_skeleton, source_revision FROM line_search WHERE line_id=$1', [line]);
  expect(result.rows).toEqual([{ normalized: 'தமிழ்', roman_skeleton: 'tamil', source_revision: 2 }]);
  const stats = await loadTermStats(db.pool, 1, edition);
  expect(new Map(stats.terms).get('தமிழ்')).toBe(1);
}

test('edit between prepare and write is skipped', async () => {
  const report = await backfill(db.pool, 1, { batchSize: 2, hooks: {
    onPrepared: async id => { if (id === song) await editLine(db.pool, line, 'தமிழ்', 1); },
  } });
  expect(report).toEqual({ written: 4, skippedStale: 1 });
  await expectEditedKeys();
});

test('edit racing the locked write waits and wins', async () => {
  let edit: Promise<{ revision: number }> | undefined;
  const report = await backfill(db.pool, 1, { batchSize: 1, hooks: {
    onLocked: async id => {
      if (id !== song) return;
      edit = editLine(db.pool, line, 'தமிழ்', 1);
      expect(await Promise.race([edit, delay(200, 'pending')])).toBe('pending');
    },
  } });
  expect(report).toEqual({ written: 5, skippedStale: 0 });
  expect(await edit).toEqual({ revision: 2 });
  await expectEditedKeys();
});

test('backfill writes every unedited song and refreshes every touched edition', async () => {
  const second = (await importEditionWithKeys(db.pool, other)).editionId;
  await db.pool.query('TRUNCATE line_search, song_search, term_stats, corpus_stats');
  expect((await loadTermStats(db.pool, 1, second)).song_count).toBe(0);
  expect(await backfill(db.pool, 1, { batchSize: 2 })).toEqual({ written: 6, skippedStale: 0 });
  expect((await db.pool.query('SELECT * FROM line_search')).rowCount).toBe(11);
  expect((await db.pool.query('SELECT * FROM song_search')).rowCount).toBe(6);
  expect((await loadTermStats(db.pool, 1, edition)).song_count).toBe(5);
  expect((await loadTermStats(db.pool, 1, second)).song_count).toBe(1);
});

// Statistics are built after the import commits, so a stop between the two
// leaves an edition without them. The importer and docker/example rely on this.
test('importing again completes an interrupted import', async () => {
  await db.pool.query('TRUNCATE term_stats, corpus_stats');
  expect((await importEditionWithKeys(db.pool, sample)).editionId).toBe(edition);
  expect((await loadTermStats(db.pool, 1, edition)).song_count).toBe(5);
  expect((await db.pool.query('SELECT * FROM song_lines')).rowCount).toBe(11);
});

test('unsupported versions and invalid batch sizes fail before changing data', async () => {
  await expect(backfill(db.pool, 2, { batchSize: 200 })).rejects.toThrow('UnknownRulesVersion');
  await expect(backfill(db.pool, 1, { batchSize: 0 })).rejects.toThrow('batchSize');
});

test('an interrupted run refreshes stats for committed batches', async () => {
  await db.pool.query('TRUNCATE line_search, song_search, term_stats, corpus_stats');
  let calls = 0;
  await expect(backfill(db.pool, 1, { batchSize: 1, hooks: {
    onLocked: async () => { if (++calls === 2) throw new Error('stop'); },
  } })).rejects.toThrow('stop');
  expect((await db.pool.query('SELECT * FROM song_search')).rowCount).toBe(1);
  expect((await loadTermStats(db.pool, 1, edition)).song_count).toBe(1);
});
