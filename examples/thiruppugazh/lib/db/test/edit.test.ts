import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { editLine } from '../edit.ts';
import { loadTermStats } from '../stats.ts';
import { openDatabase, sample } from './database.ts';

let db: Awaited<ReturnType<typeof openDatabase>>;
let edition: number;
let line: number;
beforeAll(async () => { db = await openDatabase(); }, 60_000);
beforeEach(async () => {
  await db.pool.query('TRUNCATE editions CASCADE');
  edition = (await importEditionWithKeys(db.pool, sample)).editionId;
  const { rows } = await db.pool.query(
    "SELECT l.id FROM song_lines l JOIN songs s ON s.id=l.song_id WHERE song_number='6' AND line_no=1");
  line = Number(rows[0].id);
});
afterAll(async () => db?.close());

test('editLine bumps revision and rebuilds line and song keys, including sibling revisions', async () => {
  expect(await editLine(db.pool, line, 'தமிழ்', 1)).toEqual({ revision: 2 });
  const { rows } = await db.pool.query(
    `SELECT s.revision, s.raw_import_text, l.original_text, k.roman_skeleton, k.source_revision,
            ss.terms, ss.source_revision AS song_revision
     FROM songs s JOIN song_lines l ON l.song_id=s.id JOIN line_search k ON k.line_id=l.id
     JOIN song_search ss ON ss.song_id=s.id WHERE song_number='6' ORDER BY line_no`);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ original_text: 'தமிழ்', roman_skeleton: 'tamil' });
  expect(rows[0].raw_import_text).toContain('முத்தைத்தரு');
  expect(rows[0].terms).toContain('தமிழ்');
  expect(rows[0].terms).not.toContain('முத்தைத்தரு');
  for (const row of rows) expect(row).toMatchObject({ revision: 2, song_revision: 2, source_revision: 2 });
});

test('editLine with stale expectedRevision throws RevisionConflict', async () => {
  await editLine(db.pool, line, 'தமிழ்', 1);
  await expect(editLine(db.pool, line, 'பள்ளி', 1)).rejects.toThrow('RevisionConflict');
  expect((await db.pool.query('SELECT original_text FROM song_lines WHERE id=$1', [line])).rows[0].original_text)
    .toBe('தமிழ்');
});

test('a sibling changed since preparation is detected even without a revision bump', async () => {
  await expect(editLine(db.pool, line, 'தமிழ்', 1, { onLocked: async () => {
    await db.pool.query(
      "UPDATE song_lines SET original_text='பள்ளி' WHERE song_id=(SELECT song_id FROM song_lines WHERE id=$1) AND line_no=2",
      [line]);
  } })).rejects.toThrow('RevisionConflict');
  expect((await db.pool.query("SELECT revision FROM songs WHERE song_number='6'")).rows[0].revision).toBe(1);
});

test('term stats rebuilt after edit', async () => {
  const count = async () => new Map((await loadTermStats(db.pool, 1, edition)).terms).get('பள்ளி');
  expect(await count()).toBe(1);
  await editLine(db.pool, line, 'பள்ளி பள்ளி', 1);
  expect(await count()).toBe(2);
});

test('edits over the byte cap fail before locking', async () => {
  let locked = false;
  await expect(editLine(db.pool, line, 'க'.repeat(1366), 1, {
    onLocked: async () => { locked = true; },
  })).rejects.toThrow('InputTooLarge');
  expect(locked).toBe(false);
});
