import type pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { openTestDb, seed, type MigratedDb, type Seed } from './fixtures.ts';

let db: MigratedDb;
let ids: Seed;

beforeAll(async () => {
  db = await openTestDb();
  ids = await seed(db.client);
});
afterAll(async () => {
  await db?.close();
});

/** Runs `fn` as `role` inside a transaction that is always rolled back. Test-only: SET LOCAL ROLE. */
async function asRole<T>(role: 'tamil_reader' | 'tamil_writer', fn: (c: pg.ClientBase) => Promise<T>): Promise<T> {
  const c = db.client;
  await c.query('BEGIN');
  try {
    await c.query(`SET LOCAL ROLE ${role}`);
    return await fn(c);
  } finally {
    await c.query('ROLLBACK');
  }
}

test('roles are NOLOGIN and have no admin memberships', async () => {
  const roles = await db.client.query<{ rolname: string; rolcanlogin: boolean; rolsuper: boolean }>(
    `SELECT rolname, rolcanlogin, rolsuper FROM pg_roles
     WHERE rolname IN ('tamil_reader', 'tamil_writer') ORDER BY rolname`,
  );
  expect(roles.rows).toEqual([
    { rolname: 'tamil_reader', rolcanlogin: false, rolsuper: false },
    { rolname: 'tamil_writer', rolcanlogin: false, rolsuper: false },
  ]);
  const members = await db.client.query(
    `SELECT m.* FROM pg_auth_members m JOIN pg_roles r ON r.oid IN (m.member, m.roleid)
     WHERE r.rolname IN ('tamil_reader', 'tamil_writer')`,
  );
  expect(members.rows).toEqual([]);
});

test('roles carry their statement timeouts', async () => {
  const { rows } = await db.client.query<{ rolname: string; setconfig: string[] }>(
    `SELECT r.rolname, s.setconfig FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
     WHERE s.setdatabase = 0 AND r.rolname IN ('tamil_reader', 'tamil_writer') ORDER BY r.rolname`,
  );
  expect(rows).toEqual([
    { rolname: 'tamil_reader', setconfig: ['statement_timeout=2s'] },
    { rolname: 'tamil_writer', setconfig: ['statement_timeout=60s'] },
  ]);
});

test('reader cannot select search_feedback', async () => {
  await expect(asRole('tamil_reader', (c) => c.query('SELECT * FROM search_feedback'))).rejects.toMatchObject({
    code: '42501',
  });
  await asRole('tamil_reader', async (c) => {
    const r = await c.query(
      `INSERT INTO search_feedback (query, rules_version, line_id, verdict) VALUES ('muthai tharu', 1, $1, 'correct')`,
      [ids.lineId],
    );
    expect(r.rowCount).toBe(1);
  });
});

test('reader cannot write songs', async () => {
  await expect(
    asRole('tamil_reader', (c) =>
      c.query(
        `INSERT INTO songs (edition_id, song_number, title, source_ref, raw_import_text) VALUES ($1, '7', 't', 's', 'r')`,
        [ids.editionId],
      ),
    ),
  ).rejects.toMatchObject({ code: '42501' });
  await expect(
    asRole('tamil_reader', (c) => c.query(`UPDATE song_lines SET original_text = 'x' WHERE id = $1`, [ids.lineId])),
  ).rejects.toMatchObject({ code: '42501' });
});

test('reader can read every search table', async () => {
  await asRole('tamil_reader', async (c) => {
    for (const t of [
      'editions',
      'rules_versions',
      'songs',
      'song_lines',
      'line_search',
      'song_search',
      'line_aliases',
      'alias_search',
      'term_stats',
      'corpus_stats',
    ]) {
      await c.query(`SELECT count(*) FROM ${t}`);
    }
  });
});

test('reader cannot read commentary', async () => {
  await expect(asRole('tamil_reader', (c) => c.query('SELECT * FROM song_commentary'))).rejects.toMatchObject({
    code: '42501',
  });
});

test('writer can write songs and read feedback but not edit feedback or editions', async () => {
  await asRole('tamil_writer', async (c) => {
    await c.query(
      `INSERT INTO songs (edition_id, song_number, title, source_ref, raw_import_text) VALUES ($1, '7', 't', 's', 'r')`,
      [ids.editionId],
    );
    await c.query('SELECT count(*) FROM search_feedback');
  });
  await expect(asRole('tamil_writer', (c) => c.query('DELETE FROM search_feedback'))).rejects.toMatchObject({
    code: '42501',
  });
  await expect(
    asRole('tamil_writer', (c) => c.query(`UPDATE editions SET licence_terms = 'x'`)),
  ).rejects.toMatchObject({ code: '42501' });
});
