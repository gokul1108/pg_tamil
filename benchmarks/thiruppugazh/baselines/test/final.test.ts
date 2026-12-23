import { createHash } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { parseManifest } from '@pg-tamil/importer/source';
import { scoreOnce } from '../src/final.ts';
import { benchReport } from '../src/fullReport.ts';

const edition = fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const jsonl = (rows: unknown[]) => rows.map(row => JSON.stringify(row) + '\n').join('');
const line = 'பள்ளி அறையில் படித்தான்';

function label(id: string, song: string, over: Partial<Label> = {}): Label {
  return {
    id, query: line, category: 'exact', split: 'test', song_family: song,
    edition_code: 'pilot-edition', edition_revision: '2026-12-01',
    accept: [{ song_number: song, line_no: 1, spans: [] }], accept_song: null, confusable: [], annotator: 'fixture',
    review: { state: 'approved', votes: [{ reviewer: 'r1', verdict: 'accept' }, { reviewer: 'r2', verdict: 'accept' }] },
    alias_served: false, ...over,
  };
}
const dev = [label('dev-1', 'S2', { split: 'dev' })];
const heldOut = [
  label('exact-1', 'S3', { query: 'பல்லி சுவரில் ஓடியது' }),
  // Only the frozen alias on S2 answers this, and wrongly.
  label('negative-1', 'neg-negative-1', { category: 'negative', accept: [], query: 'zzkqx vvbnm' }),
];
const aliases = jsonl([{
  id: 3, song_number: 'S2', line_no: 1, line_sha256: sha(line),
  span_start_byte: 0, span_end_byte: Buffer.byteLength(line), alias_text: 'zzkqx vvbnm',
}]);

const clean = { sha: 'c'.repeat(40), dirty: false };
const args = ['--split', 'test', '--final', '--edition', edition];

/** A workspace in which every condition of a final run holds. */
async function ready(over: { test?: Label[]; dev?: Label[]; aliases?: string; changes?: string } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-final-'));
  const text = jsonl(over.test ?? heldOut);
  const frozen = over.aliases ?? aliases;
  await writeFile(join(dir, 'dev.jsonl'), jsonl(over.dev ?? dev));
  await writeFile(join(dir, 'test.jsonl'), text);
  await writeFile(join(dir, 'test.sha256'), `${sha(text)}  test.jsonl\n`);
  await writeFile(join(dir, 'aliases.jsonl'), frozen);
  const changesPath = join(dir, 'changes.md');
  await writeFile(changesPath, over.changes ?? `- alias freeze: ${sha(frozen)}\n- final-run authorization: ok-1\n`);
  return { dir, changesPath, reportsDir: join(dir, 'reports'), env: { PG_TAMIL_FINAL_AUTH: 'ok-1' }, git: clean };
}

const recordOf = (labels: Label[]) => `final-run-${sha(jsonl(labels)).slice(0, 12)}.json`;
const at = (time: string) => new Date(`2027-01-10T${time}:00Z`);

test('a final run scores the held-out labels with the frozen aliases and records every hash', async () => {
  const opts = await ready();
  const path = await benchReport(args, { ...opts, now: at('10:00') });
  expect(path).toBe(join(opts.reportsDir, 'full-test-20270110T100000Z.md'));
  const md = await readFile(path, 'utf8');
  const data = JSON.parse(await readFile(path.replace(/md$/, 'json'), 'utf8'));

  // The alias turns a correct abstention into a wrong answer, and the report shows it.
  const negative = md.slice(md.indexOf('### negative'));
  expect(negative).toMatch(/^\| C \| 1 \| 0\.0%/m);
  expect(negative).toMatch(/^\| D \| 1 \| 100\.0%/m);
  expect(md).toContain('## G8 criteria');
  expect(md).toContain('### Research targets');
  expect(md).not.toContain('## G4 criteria');

  const manifest = await parseManifest(edition);
  const fileSha = async (path: string) =>
    createHash('sha256').update(await readFile(new URL(`../../../../${path}`, import.meta.url))).digest('hex');
  const final = { authorization: 'ok-1', labels_file_sha256: sha(jsonl(heldOut)), aliases_file_sha256: sha(aliases) };
  expect(data.environment).toMatchObject({
    corpus: { manifest_sha256: await fileSha('fixtures/editions/sample/manifest.json'), songs_sha256: sha(JSON.stringify(manifest.songs)) },
    labels_sha256: sha(JSON.stringify(heldOut)), aliases: { approved: 1 },
    bundle_sha256: await fileSha('resources/rules/v1/bundle.toml'),
    core_wasm_sha256: await fileSha('bindings/wasm/pkg/pg_tamil_wasm_bg.wasm'), git: clean, final,
  });
  expect(JSON.parse(await readFile(join(opts.reportsDir, recordOf(heldOut)), 'utf8'))).toMatchObject({ ...final, git_sha: clean.sha });
  for (const { query } of heldOut) expect(md + JSON.stringify(data)).not.toContain(query);
});

test('the held-out split is scored once, whatever the authorization', async () => {
  const opts = await ready();
  await benchReport(args, { ...opts, now: at('10:00') });
  await appendFile(opts.changesPath, 'final-run authorization: ok-2\n');
  for (const id of ['ok-1', 'ok-2']) {
    // The new reports are untracked at first, which must not hide the reason.
    await expect(benchReport(args, { ...opts, env: { PG_TAMIL_FINAL_AUTH: id }, git: { ...clean, dirty: true } })).rejects.toThrow('already scored');
  }
});

test('of two runs at the same time only one scores', async () => {
  const opts = await ready();
  const runs = await Promise.allSettled(['10:00', '11:00'].map(time => benchReport(args, { ...opts, now: at(time) })));
  expect(runs.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(String((runs.find(r => r.status === 'rejected') as PromiseRejectedResult).reason)).toContain('already scored');
  expect((await readdir(opts.reportsDir)).filter(name => name.endsWith('.md'))).toHaveLength(1);
});

test('a run whose results could have been seen cannot be repeated, and one that scored nothing can', async () => {
  const opts = await ready();
  // Every query is scored, and then the report cannot be written.
  await mkdir(opts.reportsDir);
  await writeFile(join(opts.reportsDir, 'full-test-20270110T100000Z.md'), 'taken');
  await expect(benchReport(args, { ...opts, now: at('10:00') })).rejects.toThrow('EEXIST');
  await expect(benchReport(args, opts)).rejects.toThrow('already scored');

  const record = { authorization: 'ok-1', labels_file_sha256: sha('x'), aliases_file_sha256: sha('y'), git_sha: 'z', started_at: 'now' };
  const { reportsDir } = await ready();
  await expect(scoreOnce(reportsDir, record, () => Promise.reject(new Error('database lost')))).rejects.toThrow('database lost');
  await expect(scoreOnce(reportsDir, record, async () => 'scored')).resolves.toBe('scored');
  await expect(scoreOnce(reportsDir, record, async () => 'again')).rejects.toThrow('already scored');
});

test('a final run needs the flag, the variable and the recorded authorization', async () => {
  const opts = await ready();
  await expect(benchReport(['--split', 'test', '--edition', edition], opts)).rejects.toThrow('--final');
  await expect(benchReport(['--split', 'dev', '--final', '--edition', edition], opts)).rejects.toThrow('--final');
  await expect(benchReport(args, { ...opts, env: {} })).rejects.toThrow('PG_TAMIL_FINAL_AUTH');
  await expect(benchReport(args, { ...opts, env: { PG_TAMIL_FINAL_AUTH: 'other' } })).rejects.toThrow('authorization other');
});

test('a final run is refused before it opens the held-out labels', async () => {
  const refused = async (over: Parameters<typeof ready>[0], why: string, git = clean) => {
    const opts = await ready(over);
    // Without the file, every check below must still give its own reason.
    await rm(join(opts.dir, 'test.jsonl'));
    await expect(benchReport(args, { ...opts, git })).rejects.toThrow(why);
  };
  const auth = 'final-run authorization: ok-1\n';
  await refused({}, 'uncommitted or untracked files', { ...clean, dirty: true });
  await refused({ changes: auth }, 'no "alias freeze: <sha256>" line');
  await refused({ changes: `alias freeze: ${sha('other')}\n${auth}` }, 'differs from the recorded alias freeze');
  // An authorization covers the aliases frozen before it, not a later set.
  await refused({ changes: `${auth}alias freeze: ${sha(aliases)}\n` }, 'below the last alias freeze');
  await refused({ changes: `alias freeze: ${sha(aliases)}\n${auth}alias freeze: ${sha('newer')}\n` }, 'differs from the recorded alias freeze');
  await refused({ dev: [label('dev-1', 'S4', { split: 'dev' })] }, 'alias 3: song S2 is not in a dev song family');
});

test('a final run is refused when the splits are not the frozen, separate ones', async () => {
  const changed = await ready();
  await appendFile(join(changed.dir, 'test.jsonl'), 'secret words\n');
  await expect(benchReport(args, changed)).rejects.toThrow('differs from the frozen hash');
  // Also without any alias.
  const shared = await ready({ aliases: '', dev: [...dev, label('dev-2', 'S3', { split: 'dev' })] });
  await expect(benchReport(args, shared)).rejects.toThrow('song family S3 is in both splits');
  const other = await ready({ dev: [label('dev-1', 'S2', { split: 'dev', edition_revision: 'other' })] });
  await expect(benchReport(args, other)).rejects.toThrow('edition_revision');
});

test('a label counts as unseen only if no frozen alias is on a song it accepts', async () => {
  const both = label('exact-2', 'S3', {
    query: 'பல்லி சுவரில்', accept: [{ song_number: 'S3', line_no: 1, spans: [] }, { song_number: 'S2', line_no: 1, spans: [] }],
  });
  const crossing = label('cross-1', 'S5', {
    category: 'cross_line', query: 'பெருமாளே பெருமாளே', accept: [], accept_song: { song_number: 'S2', supporting_lines: [1, 2] },
  });
  // A negative label has no right answer that an alias could serve, so its wrong answer always counts.
  const negative = { ...heldOut[1]!, alias_served: true };
  const md = await readFile(await benchReport(args, await ready({ test: [heldOut[0]!, both, crossing, negative] })), 'utf8');
  const [unseen, served] = md.slice(md.indexOf('## Unseen queries')).split('## Alias-served queries') as [string, string];
  expect(unseen).toMatch(/### exact[^#]*\| D \| 1 \|/);
  expect(served).toMatch(/### exact[^#]*\| D \| 1 \|/);
  expect(served).toContain('### cross_line');
  expect(unseen).toMatch(/### negative[^#]*\| D \| 1 \| 100\.0%/);
  expect(served).not.toContain('### negative');
  expect(md).toContain('moved 2 labels out of the unseen ones');
});

test('an empty alias freeze is allowed', async () => {
  const opts = await ready({ aliases: '' });
  const md = await readFile(await benchReport(args, opts), 'utf8');
  expect(md.slice(md.indexOf('### negative'))).toMatch(/^\| D \| 1 \| 0\.0%/m);
});
