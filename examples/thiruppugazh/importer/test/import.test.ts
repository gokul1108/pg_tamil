import { createHash } from 'node:crypto';
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, testDatabase } from '@pg-tamil/sql/db';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, onTestFinished, test } from 'vitest';
import { ImportError, importEdition, parseManifest } from '@pg-tamil/importer/source';

const editions = fileURLToPath(new URL('../../../../fixtures/editions/', import.meta.url));
const sample = join(editions, 'sample');
let db: Awaited<ReturnType<typeof testDatabase>>;
let pool: pg.Pool;
let client: pg.PoolClient;

beforeAll(async () => {
  db = await testDatabase();
  pool = new pg.Pool({ connectionString: db.url });
  client = await pool.connect();
  await migrate(client);
}, 60_000);

beforeEach(async () => {
  await client.query('DELETE FROM songs');
  await client.query('DELETE FROM editions');
});

afterAll(async () => {
  client?.release();
  await pool?.end();
  await db?.drop();
});

async function copySample() {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-edition-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await cp(sample, dir, { recursive: true });
  return dir;
}

async function expectFailure(dir: string, code: ImportError['code']) {
  const result = importEdition(client, dir);
  await expect(result).rejects.toBeInstanceOf(ImportError);
  await expect(result).rejects.toMatchObject({ code });
}

test('imports sample edition with counts 5 songs / 11 lines', async () => {
  const report = await importEdition(client, sample);
  expect(report).toEqual({ editionId: expect.any(Number), songs: 5, lines: 11, status: 'imported' });
  const bytes = await readFile(join(sample, 'manifest.json'));
  const { rows } = await client.query(
    'SELECT licence_terms, manifest_sha256 FROM editions WHERE id = $1', [report.editionId],
  );
  expect(rows).toEqual([{
    licence_terms: 'test fixture; synthetic lines marked',
    manifest_sha256: createHash('sha256').update(bytes).digest('hex'),
  }]);
  const lines = await client.query(
    `SELECT song_number, line_no, line_kind, original_text
     FROM songs JOIN song_lines ON song_id = songs.id
     WHERE edition_id = $1 ORDER BY song_number, line_no`, [report.editionId],
  );
  expect(lines.rows.map(({ song_number, line_no, line_kind, original_text }) =>
    [song_number, line_no, line_kind, original_text])).toEqual([
    ['6', 1, 'lyric', 'முத்தைத்தரு பத்தித் திருநகை'],
    ['6', 2, 'lyric', 'அத்திக்கிறை சத்திச் சரவண'],
    ['6', 3, 'lyric', 'பெருமாளே'],
    ['S2', 1, 'lyric', 'பள்ளி அறையில் படித்தான்'],
    ['S2', 2, 'lyric', 'பெருமாளே'],
    ['S3', 1, 'lyric', 'பல்லி சுவரில் ஓடியது'],
    ['S3', 2, 'lyric', 'பெருமாளே'],
    ['S4', 1, 'heading', 'திருப்புகழ் மாதிரி'],
    ['S4', 2, 'lyric', 'முருகன் temple வழிபாடு'],
    ['S4', 3, 'lyric', 'பெருமாளே'],
    ['S5', 1, 'lyric', 'பெருமாளே'],
  ]);
  expect((await client.query('SELECT 1 FROM line_search UNION ALL SELECT 1 FROM song_search')).rows).toEqual([]);
});

test('second import of same revision is unchanged', async () => {
  const first = await importEdition(client, sample);
  expect(await importEdition(client, sample)).toEqual({ ...first, status: 'unchanged' });
  expect((await client.query('SELECT 1 FROM song_lines')).rowCount).toBe(11);
});

test('same code+revision with different bytes throws EditionChecksumMismatch', async () => {
  await importEdition(client, sample);
  const dir = await copySample();
  await appendFile(join(dir, 'manifest.json'), '\n');
  await expectFailure(dir, 'EditionChecksumMismatch');
  expect((await client.query('SELECT 1 FROM songs')).rowCount).toBe(5);
});

test('line_no gap throws LineNumberGap', async () => {
  const dir = await copySample();
  const file = join(dir, 'songs/0006.json');
  const song = JSON.parse(await readFile(file, 'utf8'));
  song.lines.splice(1, 1);
  await writeFile(file, JSON.stringify(song));
  await expectFailure(dir, 'LineNumberGap');
});

test('failure mid-import leaves no rows', async () => {
  const dir = await copySample();
  const file = join(dir, 'songs/S3.json');
  const song = JSON.parse(await readFile(file, 'utf8'));
  song.lines[0].kind = 'commentary';
  await writeFile(file, JSON.stringify(song));
  await expectFailure(dir, 'InvalidLineKind');
  expect((await client.query('SELECT 1 FROM songs')).rowCount).toBe(0);
  expect((await client.query('SELECT 1 FROM editions')).rowCount).toBe(0);
});

test('duplicate song numbers throw DuplicateSongNumber', async () => {
  const dir = await copySample();
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.songs.push(manifest.songs[0]);
  await writeFile(file, JSON.stringify(manifest));
  await expectFailure(dir, 'DuplicateSongNumber');
});

test('retains the raw snapshot independently of individual lines', async () => {
  const dir = await copySample();
  const file = join(dir, 'songs/0006.json');
  const song = JSON.parse(await readFile(file, 'utf8'));
  song.raw_text = '  முத்தைத்தரு\r\nபத்தித் திருநகை\n';
  song.lines[0].stanza_no = 3;
  await writeFile(file, JSON.stringify(song));
  await importEdition(client, dir);
  const { rows } = await client.query(
    `SELECT raw_import_text, stanza_no FROM songs JOIN song_lines ON song_id = songs.id
     WHERE song_number = '6' AND line_no = 1`,
  );
  expect(rows).toEqual([{ raw_import_text: song.raw_text, stanza_no: 3 }]);
});

test('a database failure at S3 rolls back earlier inserts', async () => {
  await client.query("ALTER TABLE songs ADD CONSTRAINT reject_s3 CHECK (song_number <> 'S3')");
  try {
    await expect(importEdition(client, sample)).rejects.toMatchObject({ code: '23514' });
    expect((await client.query('SELECT 1 FROM editions UNION ALL SELECT 1 FROM songs UNION ALL SELECT 1 FROM song_lines')).rows).toEqual([]);
  } finally {
    await client.query('ALTER TABLE songs DROP CONSTRAINT reject_s3');
  }
});

test('other-edition has its own copy of song 6', async () => {
  const first = await importEdition(client, sample);
  const other = join(editions, 'sample-other');
  expect((await parseManifest(other)).code).toBe('other-edition');
  const second = await importEdition(client, other);
  expect(second.editionId).not.toBe(first.editionId);
  expect(second).toMatchObject({ songs: 1, lines: 1, status: 'imported' });
  const { rows } = await client.query(
    `SELECT song_number, original_text FROM songs JOIN song_lines ON song_id = songs.id
     WHERE edition_id = $1 AND line_no = 1`, [second.editionId],
  );
  expect(rows).toEqual([{ song_number: '6', original_text: 'முத்தைத்தரு பத்தித் திருநகை' }]);
});

test('the sample editions mark their real lines, at most two of one song', async () => {
  for (const [dir, real] of [[sample, [['6', 1], ['6', 2]]], [join(editions, 'sample-other'), [['6', 1]]]] as const) {
    const { songs } = await parseManifest(dir);
    const realLines = songs.flatMap((song) =>
      song.lines.filter((line) => !line.synthetic).map((line) => [song.song_number, line.line_no]),
    );
    expect(realLines).toEqual(real);
  }
});

test('concurrent imports return one edition', async () => {
  const other = await pool.connect();
  try {
    const reports = await Promise.all([importEdition(client, sample), importEdition(other, sample)]);
    expect(reports.map((r) => r.status).sort()).toEqual(['imported', 'unchanged']);
    expect(reports[0].editionId).toBe(reports[1].editionId);
    expect((await client.query('SELECT 1 FROM song_lines')).rowCount).toBe(11);
  } finally {
    other.release();
  }
});
