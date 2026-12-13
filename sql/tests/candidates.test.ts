import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importEdition } from '@pg-tamil/importer/source';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { migrate, testDatabase } from '../src/db.ts';
import keys from './fixtures/sample-keys.json' with { type: 'json' };

const opening = 'முத்தைத்தரு பத்தித் திருநகை';
const alias = keys.find((k) => k.normalized === 'முத்தை தரு')!;
const files = { a: 'a_literal', b: 'b_compact', c: 'c_skeleton', d: 'd_song', e: 'e_alias' };
type Patterns = (string | null)[];

let db: Awaited<ReturnType<typeof testDatabase>>;
let pool: pg.Pool;
let client: pg.PoolClient;
let editionId: number;
let openingId: string;

async function insertKeys() {
  return client.query(
    `INSERT INTO line_search
     SELECT l.id, 1, s.revision, k.normalized, k.compact_ascii, k.roman_key, k.roman_skeleton
     FROM song_lines l JOIN songs s ON s.id = l.song_id
     JOIN jsonb_to_recordset($1) AS k(normalized text, compact_ascii text, roman_key text, roman_skeleton text)
       ON k.normalized = l.original_text
     ON CONFLICT DO NOTHING`,
    [JSON.stringify(keys)],
  );
}

beforeAll(async () => {
  db = await testDatabase();
  pool = new pg.Pool({ connectionString: db.url });
  client = await pool.connect();
  await migrate(client);
  const editions = fileURLToPath(new URL('../../fixtures/editions/', import.meta.url));
  const sample = await importEdition(client, editions + 'sample');
  const other = await importEdition(client, editions + 'sample-other');
  editionId = sample.editionId;
  await client.query(`
    INSERT INTO rules_versions (version, profile, bundle_sha256, status)
    VALUES (1, 'literature', repeat('0', 64), 'active'), (2, 'literature', repeat('1', 64), 'backfilling')
  `);
  expect((await insertKeys()).rowCount).toBe(sample.lines + other.lines);

  // Give the identical opening in each edition an approved alias.
  const { rows } = await client.query<{ id: string; edition_id: string }>(
    `SELECT l.id, s.edition_id FROM song_lines l JOIN songs s ON s.id = l.song_id
     WHERE l.original_text = $1`, [opening],
  );
  expect(rows).toHaveLength(2);
  openingId = rows.find((row) => Number(row.edition_id) === editionId)!.id;
  for (const row of rows) await addAlias(row.id);
});

afterAll(async () => {
  client?.release();
  await pool?.end();
  await db?.drop();
});

beforeEach(async () => {
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
});

async function addAlias(lineId: string, state = 'approved', stale = false) {
  await client.query(
    `WITH added AS (
       INSERT INTO line_aliases (line_id, line_sha256, span_start_byte, span_end_byte, alias_text, provenance, review_state)
       SELECT id, CASE WHEN $1 THEN repeat('0', 64) ELSE encode(sha256(convert_to(original_text, 'UTF8')), 'hex') END,
              0, $2, $3, 'test', $4
       FROM song_lines WHERE id = $5 RETURNING id
     )
     INSERT INTO alias_search SELECT id, 1, $6, $7 FROM added`,
    [stale, Buffer.byteLength('முத்தைத்தரு'), alias.normalized, state, lineId, alias.compact_ascii, alias.roman_skeleton],
  );
}

async function run(branch: keyof typeof files, first: string | Patterns, fourth?: Patterns) {
  const sql = readFileSync(new URL(`../candidates/${files[branch]}.sql`, import.meta.url), 'utf8');
  const params = fourth ? [first, 1, editionId, fourth] : [first, 1, editionId];
  const { fields, rows } = await client.query(sql, params);
  expect(fields.map((f) => f.name)).toEqual([
    'line_id', 'song_id', 'song_number', 'line_no', 'source_revision', 'original_text',
    'normalized', 'compact_ascii', 'roman_key', 'roman_skeleton', 'branch',
    'skeleton_distance_bp', 'variant_index', 'alias_id', 'alias_span_start_byte',
    'alias_span_end_byte', 'alias_matched_by',
  ]);
  for (const row of rows) {
    expect(row.branch).toBe(branch);
    if (branch !== 'c') expect([row.skeleton_distance_bp, row.variant_index]).toEqual([null, null]);
    if (branch !== 'e') {
      expect([row.alias_id, row.alias_span_start_byte, row.alias_span_end_byte, row.alias_matched_by])
        .toEqual([null, null, null, null]);
    }
  }
  return rows;
}

test('branch_a_literal', async () => {
  expect(await run('a', 'சரவண')).toMatchObject([{ song_number: '6', line_no: 2 }]);
});

test('branch_b_compact', async () => {
  expect(await run('b', ['%paLLi%', '%palli%'])).toMatchObject([
    { song_number: 'S2', line_no: 1 }, { song_number: 'S3', line_no: 1 },
  ]);
});

test('branch_c_skeleton', async () => {
  const rows = await run('c', ['atikiraisatisaravana']);
  expect(rows[0]).toMatchObject({ song_number: '6', line_no: 2, skeleton_distance_bp: 0, variant_index: 0 });
});

test('branch_d_cross_line_muthai_saravana', async () => {
  expect(await run('d', ['%muttY%', '%caravaNa%'], [null, null])).toMatchObject([
    { song_number: '6', line_no: 1 }, { song_number: '6', line_no: 2 },
  ]);
});

test('branch_e_alias', async () => {
  expect(await run('e', ['%muttYtaru%'], [])).toMatchObject([{
    song_number: '6', line_no: 1, alias_id: expect.any(String),
    alias_span_start_byte: 0, alias_span_end_byte: Buffer.byteLength('முத்தைத்தரு'),
  }]);
});

async function expectOpeningIds(expected: string[]) {
  const results = [
    await run('a', 'முத்தை'),
    await run('b', ['%muttY%']),
    await run('c', ['mutaitaru']),
    await run('d', ['%muttY%', '%taru%'], [null, null]),
    await run('e', ['%muttYtaru%'], []),
  ];
  for (const rows of results) {
    // C also returns distant neighbors. Check only the two editions' identical openings.
    const hits = rows.filter((row) => row.original_text === opening);
    expect(hits.map((row) => row.line_id)).toEqual(expected);
    for (const hit of hits) expect(hit).toMatchObject(keys.find((k) => k.normalized === opening)!);
  }
}

test('isolation_other_edition', async () => {
  await expectOpeningIds([openingId]);
});

test('isolation_stale_revision', async () => {
  await client.query('UPDATE songs SET revision = revision + 1 WHERE edition_id = $1', [editionId]);
  await expectOpeningIds([]);
});

test('isolation_non_lyric', async () => {
  const { rows } = await client.query("SELECT id FROM song_lines WHERE line_kind = 'heading'");
  const headingId = rows[0].id;
  await addAlias(headingId);
  expect(await run('a', 'திருப்புகழ்')).toEqual([]);
  expect(await run('b', ['%tiruppukaz%'])).toEqual([]);
  expect((await run('c', ['tirupukalmatiri'])).map((r) => r.line_id)).not.toContain(headingId);
  expect(await run('d', ['%tiruppukaz%', '%mAtiri%'], [null, null])).toEqual([]);
  expect((await run('e', ['%muttYtaru%'], [])).map((r) => r.line_id)).toEqual([openingId]);
});

test('isolation_two_versions_populated', async () => {
  // Make the alias an exact line match only in v2. A final v1 join alone
  // must not let v2 influence C's distances or D's supporting lines.
  await client.query(
    `INSERT INTO line_search
     SELECT line_id, 2, source_revision, $1, $2, $3, $4 FROM line_search WHERE line_id = $5`,
    [alias.normalized, alias.compact_ascii, alias.roman_key, alias.roman_skeleton, openingId],
  );
  await client.query('INSERT INTO alias_search SELECT alias_id, 2, compact_ascii, roman_skeleton FROM alias_search');
  await expectOpeningIds([openingId]);
  const hits = await run('c', [alias.roman_skeleton]);
  expect(hits.find((r) => r.line_id === openingId)?.skeleton_distance_bp).toBeGreaterThan(0);
  expect(await run('d', ['%muttYtaru%', '%caravaNa%'], [null, null])).toEqual([]);
});

// Repeat a synthetic sample line across songs, retaining its oracle keys.
async function repeatLine(text: string, songs: number, lines: number) {
  await client.query(
    `WITH added AS (
       INSERT INTO songs (edition_id, song_number, title, source_ref, raw_import_text)
       SELECT $1, $2 || '-' || i, 'synthetic', 'test', $2 FROM generate_series(1, $3::int) i
       RETURNING id
     )
     INSERT INTO song_lines (song_id, line_no, original_text)
     SELECT id, n, $2 FROM added CROSS JOIN generate_series(1, $4::int) n`,
    [editionId, text, songs, lines],
  );
  expect((await insertKeys()).rowCount).toBe(songs * lines);
}

test('branch_c_ties_are_kept_then_trimmed', async () => {
  const text = 'பள்ளி அறையில் படித்தான்';
  await repeatLine(text, 1, 69);
  const { rows } = await client.query('SELECT id FROM song_lines WHERE original_text = $1 ORDER BY id', [text]);
  expect(rows).toHaveLength(70);
  const hits = await run('c', ['paliaraiyilpatitan']);
  expect(hits.map((r) => r.line_id)).toEqual(rows.slice(0, 50).map((r) => r.id));
  expect(hits.every((r) => r.skeleton_distance_bp === 0)).toBe(true);
});

test('branch_c_picks_lowest_distance_then_variant_index', async () => {
  // Both near matches share the first 8 of 10 trigrams, missing the final vowel and boundary.
  const hits = await run('c', ['perumale', 'mutaitara', 'mutaitari']);
  expect(hits.filter((r) => r.line_id === openingId)).toMatchObject([
    { skeleton_distance_bp: 2000, variant_index: 1 },
  ]);
});

test('branch_c_global_limit_100', async () => {
  await repeatLine('பள்ளி அறையில் படித்தான்', 1, 40);
  await repeatLine('பல்லி சுவரில் ஓடியது', 1, 40);
  await repeatLine('முருகன் temple வழிபாடு', 1, 40);
  const hits = await run('c', ['paliaraiyilpatitan', 'palisuvarilotiyatu', 'murukantemplevalipatu']);
  expect(new Set(hits.map((r) => r.line_id)).size).toBe(100);
  expect(hits).toHaveLength(100);
  expect(hits.every((r) => r.skeleton_distance_bp === 0)).toBe(true);
});

test('branch_d_requires_all_fragments', async () => {
  expect(await run('d', ['%muttY%', null], [null, '%temple%'])).toEqual([]);
  expect(await run('d', ['%muttY%', null], [null, '%saravana%'])).toMatchObject([
    { song_number: '6', line_no: 1 }, { song_number: '6', line_no: 2 },
  ]);
});

test('branch_d_null_pattern_ignored', async () => {
  expect(await run('d', ['%muttY%', null], [null, null])).toEqual([]);
});

test('branch_d_song_and_line_limits', async () => {
  await repeatLine('பள்ளி அறையில் படித்தான்', 51, 1);
  const songs = await run('d', ['%paLLi%', '%paTittAQ%'], [null, null]);
  expect(songs).toHaveLength(50);
  expect(new Set(songs.map((r) => r.song_id)).size).toBe(50);

  await repeatLine('பல்லி சுவரில் ஓடியது', 35, 3);
  const lines = await run('d', ['%palli%', '%cuvaril%'], [null, null]);
  expect(lines).toHaveLength(100);
  expect(new Set(lines.map((r) => r.line_id)).size).toBe(100);
});

test('branch_e_excludes_unapproved_and_hash_mismatch', async () => {
  await addAlias(openingId, 'proposed');
  await addAlias(openingId, 'disabled');
  await addAlias(openingId, 'approved', true);
  expect(await run('e', ['%muttYtaru%'], [])).toMatchObject([{ line_id: openingId }]);
});

test('branch_e_wrong_version_alias_key_ignored', async () => {
  await client.query('UPDATE alias_search SET rules_version = 2');
  expect(await run('e', ['%muttYtaru%'], ['%mutaitaru%'])).toEqual([]);
});

test('branch_e_matched_by', async () => {
  expect(await run('e', ['%muttYtaru%'], ['%mutaitaru%'])).toMatchObject([{ alias_matched_by: 'compact' }]);
  expect(await run('e', [], ['%mutaitaru%'])).toMatchObject([{ alias_matched_by: 'skeleton' }]);
});
