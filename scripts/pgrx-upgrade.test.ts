// T8.1: upgrade and downgrade of the installed pg_tamil extension. Needs
// PG_TAMIL_PGRX_URL (a local server with the extension) and cargo.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type pg from 'pg';
import { testDatabase, withClient } from './db.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);
const server = process.env.PG_TAMIL_PGRX_URL;

/**
 * Every parity fixture through the SQL functions of `url`, against native Rust.
 * `pretest:pgrx-upgrade` first checks native Rust against the hand-derived fixtures.
 */
async function assertGoldens(url: string, label: string): Promise<void> {
  const out = `target/parity/upgrade-${label}`;
  await run('cargo', ['run', '-q', '-p', 'parity-gen', '--', '--pgrx', 'fixtures', out],
    { cwd: root, env: { ...process.env, PG_TAMIL_PGRX_URL: url } });
  await run('diff', ['-r', 'target/parity/native', out], { cwd: root });
  await assertFixedAnswers(url);
}

/**
 * The functions that the parity fixtures do not cover, with fixed answers:
 * C3 counts, the C8 variants of a query, and the C18 ranking example.
 */
async function assertFixedAnswers(url: string): Promise<void> {
  const { rows: [r] } = await withClient(url, c => c.query(`
    SELECT tamil_length('தமிழ்') AS length,
      (SELECT string_agg(variant || '/' || kind || '/' || cost, ', ' ORDER BY ord)
       FROM tamil_candidates('aththikku irai', 'literature', 1) WITH ORDINALITY AS t(variant, kind, cost, ord)) AS variants,
      tamil_explain_match('முத்தைத்தரு பத்தித் திருநகை', 'muthai tharu pathi', 'literature', 1) AS explanation`));
  assert.equal(r.length, 3);
  assert.equal(r.variants, 'aththikku irai/literal/0, aththikku ire/spelling/300, aththikk irai/elision/400');
  assert.deepEqual(r.explanation, {
    matched: true, accepted: true, tier: 'approximate', match_kind: 'transliteration', score: 6873, accept_threshold: 5000,
    spans: [{ start: 1, end: 20, unit: 'char' }], evidence: ['ordered_terms', 'roman_skeleton', 'token_coverage'],
    penalties: { variant: 'muthai tharu pathi', variant_kind: 'literal', variant_cost: 0, skeleton_distance_bp: 714 },
  });
}

const version = async (c: pg.ClientBase) =>
  (await c.query(`SELECT extversion FROM pg_extension WHERE extname = 'pg_tamil'`)).rows[0]?.extversion;

/** Everything a caller can see of the extension's functions, except the version. */
const surface = async (c: pg.ClientBase) => (await c.query(
  `SELECT p.oid::regprocedure::text AS f, pg_get_function_result(p.oid) AS result,
          p.provolatile, p.proisstrict, p.proparallel, p.prosecdef, p.prosrc
   FROM pg_proc p JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
   JOIN pg_extension e ON d.refclassid = 'pg_extension'::regclass AND d.refobjid = e.oid
   WHERE e.extname = 'pg_tamil' ORDER BY f`)).rows;

test('upgrade 1.0.0 to 1.0.1 and back keeps the version 1 outputs', { skip: !server }, async () => {
  await run('cargo', ['run', '-q', '-p', 'parity-gen', '--', 'fixtures', 'target/parity/native'], { cwd: root });
  const [db, fresh] = [await testDatabase(server), await testDatabase(server)];
  try {
    const current = await withClient(fresh.url, async c => {
      await c.query('CREATE EXTENSION pg_tamil');
      assert.equal(await version(c), '1.0.1');
      return surface(c);
    });
    assert.equal(current.length, 9);

    await withClient(db.url, async c => {
      await c.query(`CREATE EXTENSION pg_tamil VERSION '1.0.0'`);
      assert.equal(await version(c), '1.0.0');
      // Stored keys and an index, as an application would have them.
      await c.query(`CREATE TABLE lines (line text, skeleton text GENERATED ALWAYS AS
        (tamil_search_keys(line, 'literature', 1) ->> 'roman_skeleton') STORED)`);
      await c.query(`CREATE INDEX lines_normalized ON lines (tamil_normalize(line, 1))`);
      await c.query(`INSERT INTO lines SELECT 'முத்தைத்தரு பத்தித் திருநகை ' || i FROM generate_series(1, 200) i`);
    });
    await assertGoldens(db.url, 'before');

    await withClient(db.url, async c => {
      await c.query('ALTER EXTENSION pg_tamil UPDATE');
      assert.equal(await version(c), '1.0.1');
      assert.deepEqual(await surface(c), current, 'an upgraded database equals a fresh install');
      const { rows: [r] } = await c.query(
        `SELECT count(*)::int AS stale FROM lines
         WHERE skeleton IS DISTINCT FROM tamil_search_keys(line, 'literature', 1) ->> 'roman_skeleton'`);
      assert.equal(r.stale, 0);
      await c.query('SET enable_seqscan = off');
      const lookup = `SELECT line FROM lines WHERE tamil_normalize(line, 1) = 'முத்தைத்தரு பத்தித் திருநகை 7'`;
      assert.match((await c.query(`EXPLAIN ${lookup}`)).rows.map(x => x['QUERY PLAN']).join('\n'), /lines_normalized/);
      assert.equal((await c.query(lookup)).rowCount, 1);
    });
    await assertGoldens(db.url, 'after');

    await withClient(db.url, async c => {
      // Dependent objects block the removal instead of vanishing with it.
      await assert.rejects(c.query('DROP EXTENSION pg_tamil'), { code: '2BP01' });
      await c.query('DROP TABLE lines');
      await c.query('DROP EXTENSION pg_tamil');
      await c.query(`CREATE EXTENSION pg_tamil VERSION '1.0.0'`);
      assert.equal(await version(c), '1.0.0');
      assert.deepEqual(await surface(c), current);
    });
    await assertGoldens(db.url, 'downgraded');
  } finally {
    await Promise.all([db.drop(), fresh.drop()]);
  }
});
