import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { expect, test } from 'vitest';
import type { SearchSystem } from '@pg-tamil/harness/src/run.ts';
import { proposeAlias, setAliasState } from '@pg-tamil/lib/db/aliases';
import { searchEdition } from '@pg-tamil/lib/search/search';
import { parseManifest } from '@pg-tamil/importer/source';
import { exportAliases, loadAliases, readAliases, writeAliases, type FrozenAlias } from '../src/aliases.ts';
import { withEdition } from '../src/edition.ts';

const manifest = await parseManifest(fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url)));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const line = 'பள்ளி அறையில் படித்தான்';
/** A frozen alias for the first line of the synthetic song S2. */
const alias = (over: Partial<FrozenAlias> = {}): FrozenAlias => ({
  id: 7, song_number: 'S2', line_no: 1, line_sha256: sha(line),
  span_start_byte: 0, span_end_byte: Buffer.byteLength(line), alias_text: 'zzkqx vvbnm', ...over,
});

const inSample = (fn: (db: { pool: pg.Pool; id: number; d: SearchSystem }) => Promise<void>) =>
  withEdition(manifest, ['D'], ({ systems: [d], pool, id }) => fn({ pool, id, d: d! }));
async function lineId(pool: pg.Pool, song: string, lineNo: number) {
  const { rows } = await pool.query(
    'SELECT l.id FROM song_lines l JOIN songs s ON s.id=l.song_id WHERE s.song_number=$1 AND l.line_no=$2', [song, lineNo]);
  return Number(rows[0].id);
}
async function propose(pool: pg.Pool, song: string, aliasText: string, state?: 'approved' | 'disabled', spanEndByte = 3) {
  const id = await proposeAlias(pool, {
    lineId: await lineId(pool, song, 1), spanStartByte: 0, spanEndByte, aliasText, provenance: 'private reviewer note',
  });
  if (state) await setAliasState(pool, id, state);
  return id;
}

test('approved aliases survive export, file and import into another database', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'pg-tamil-alias-')), 'aliases.jsonl');
  let written = '';
  let ids: number[] = [];
  await inSample(async ({ pool }) => {
    await propose(pool, 'S2', 'never approved');
    ids = [await propose(pool, 'S3', 'zzkqx vvbnm', 'approved'), await propose(pool, 'S2', 'qqjxw vvbnm', 'approved')];
    await propose(pool, 'S2', 'switched off', 'disabled');
    written = await writeAliases(path, await exportAliases(pool, manifest, new Set(['6', 'S2', 'S3'])));
  });
  const text = await readFile(path, 'utf8');
  expect(written).toBe(sha(text));
  expect(text).not.toContain('private reviewer note');
  const frozen = await readAliases(path);
  expect(frozen.sha256).toBe(written);
  // Alias IDs break ties in ranking, so the file keeps their order.
  expect(frozen.aliases.map(({ id, song_number }) => [id, song_number])).toEqual([[ids[0], 'S3'], [ids[1], 'S2']]);

  await inSample(async ({ pool, id, d }) => {
    expect((await d.search('zzkqx vvbnm')).status).toBe('no_confident_match');
    await loadAliases(pool, id, frozen.aliases);
    expect(await d.search('zzkqx vvbnm')).toMatchObject({ status: 'ok', lines: [{ song_number: 'S3', line_no: 1 }] });
    expect(await d.search('qqjxw vvbnm')).toMatchObject({ status: 'ok', lines: [{ song_number: 'S2', line_no: 1 }] });
  });
});

test('two aliases with one text on one line keep the order that production breaks the tie by', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-alias-'));
  const spans = async (pool: pg.Pool, id: number) => {
    const { response } = await searchEdition('zzkqx vvbnm', { pool, id, edition: manifest.code });
    return response.results.map(({ song_number, spans }) => [song_number, spans]);
  };
  let production: unknown;
  await inSample(async ({ pool, id }) => {
    // One Tamil code point is 3 bytes, so the first alias marks one unit and the second marks two.
    await propose(pool, 'S2', 'zzkqx vvbnm', 'approved', 3);
    await propose(pool, 'S2', 'zzkqx vvbnm', 'approved', 6);
    production = await spans(pool, id);
    expect(production).toEqual([['S2', [{ start: 0, end: 1, unit: 'utf16' }]]]);
    await writeAliases(join(dir, 'aliases.jsonl'), await exportAliases(pool, manifest, new Set(['S2'])));
  });
  const { aliases } = await readAliases(join(dir, 'aliases.jsonl'));
  await inSample(async ({ pool, id }) => {
    await loadAliases(pool, id, aliases);
    expect(await spans(pool, id)).toEqual(production);
  });
});

test('export refuses an approved alias that production cannot find', async () => {
  await inSample(async ({ pool, d }) => {
    const id = await propose(pool, 'S2', 'zzkqx vvbnm', 'approved');
    const refused = () => expect(exportAliases(pool, manifest, new Set(['S2']))).rejects.toThrow(`alias ${id}: production does not serve it`);
    await pool.query('UPDATE songs SET revision=revision+1');
    await refused();
    await pool.query('UPDATE songs SET revision=revision-1');
    await expect(exportAliases(pool, manifest, new Set(['S2']))).resolves.toHaveLength(1);
    await pool.query('DELETE FROM alias_search');
    expect((await d.search('zzkqx vvbnm')).status).toBe('no_confident_match');
    await refused();
    await pool.query("UPDATE rules_versions SET bundle_sha256='other'");
    await expect(exportAliases(pool, manifest, new Set(['S2']))).rejects.toThrow('other search rules');
  });
});

test('a frozen file is never overwritten, and an empty one is valid', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'pg-tamil-alias-')), 'aliases.jsonl');
  await writeAliases(path, []);
  expect(await readAliases(path)).toEqual({ aliases: [], sha256: sha('') });
  await expect(writeAliases(path, [alias()])).rejects.toThrow('EEXIST');
});

test('export refuses aliases that production does not serve or that may not be curated', async () => {
  const dev = new Set(['6', 'S2']);
  await inSample(async ({ pool }) => {
    const id = await propose(pool, 'S3', 'zzkqx vvbnm', 'approved');
    await expect(exportAliases(pool, manifest, dev)).rejects.toThrow(`alias ${id}: song S3 is not in a dev song family`);
    await setAliasState(pool, id, 'disabled');
    const stale = await propose(pool, 'S2', 'zzkqx vvbnm', 'approved');
    await pool.query('UPDATE song_lines SET original_text=$2 WHERE id=$1', [await lineId(pool, 'S2', 1), 'மாற்றிய வரி']);
    await expect(exportAliases(pool, manifest, dev)).rejects.toThrow(`alias ${stale}: its line changed after approval`);
    // Approved again on the edited line: current in the database, but not a line of this edition.
    await setAliasState(pool, stale, 'disabled');
    const edited = await propose(pool, 'S2', 'zzkqx vvbnm', 'approved');
    await expect(exportAliases(pool, manifest, dev)).rejects.toThrow(`alias ${edited}: its line differs from the edition`);
    await expect(exportAliases(pool, { ...manifest, revision: 'other' }, dev)).rejects.toThrow('is not in this database');
  });
});

test('import refuses an alias whose line is missing, different or not a lyric', async () => {
  await inSample(async ({ pool, id }) => {
    await expect(loadAliases(pool, id, [alias({ line_no: 9 })])).rejects.toThrow('alias 7: S2, line 9 is not in the edition');
    await expect(loadAliases(pool, id, [alias({ line_sha256: sha('another') })])).rejects.toThrow('alias 7: its line differs from the edition');
    const heading = alias({ song_number: 'S4', line_sha256: sha('திருப்புகழ் மாதிரி'), span_end_byte: 3 });
    await expect(loadAliases(pool, id, [heading])).rejects.toThrow('alias 7: not a valid alias');
    await expect(loadAliases(pool, id, [alias({ span_end_byte: 1 })])).rejects.toThrow('alias 7: not a valid alias');
  });
});

test('reading refuses malformed records and changed order without repeating their text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-alias-'));
  const read = async (...rows: unknown[]) => {
    const path = join(dir, 'aliases.jsonl');
    await writeFile(path, rows.map(row => (typeof row === 'string' ? row : JSON.stringify(row)) + '\n').join(''));
    return readAliases(path);
  };
  await expect(read({ ...alias(), provenance: 'x' })).rejects.toThrow(/line 1/);
  await expect(read({ ...alias(), line_sha256: 'short' })).rejects.toThrow(/line 1.*line_sha256/);
  await expect(read(alias({ id: 8 }), alias({ id: 7 }))).rejects.toThrow('line 2: IDs must increase');
  await expect(read(alias(), alias())).rejects.toThrow('line 2: IDs must increase');
  await expect(read('{"alias_text":"secret words')).rejects.toThrow(/line 1: invalid JSON$/);
});
