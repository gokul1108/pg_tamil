import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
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

test('a final run scores the held-out labels with the frozen aliases and records every hash', async () => {
  const opts = await ready();
  const path = await benchReport(args, { ...opts, now: new Date('2027-01-10T10:00:00Z') });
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
  expect(md).toContain('No earlier final run is on record.');

  const hash = expect.stringMatching(/^[0-9a-f]{64}$/);
  expect(data.environment).toMatchObject({
    corpus: { manifest_sha256: hash, songs_sha256: hash }, aliases: { approved: 1, sha256: hash },
    bundle_sha256: hash, core_wasm_sha256: hash, git: clean,
    final: {
      authorization: 'ok-1', earlier_runs: 0, aliases_file_sha256: sha(aliases), labels_file_sha256: sha(jsonl(heldOut)),
    },
  });
  for (const { query } of heldOut) expect(md + JSON.stringify(data)).not.toContain(query);
});

test('one authorization allows one final run, and a second one is counted', async () => {
  const opts = await ready();
  await benchReport(args, { ...opts, now: new Date('2027-01-10T10:00:00Z') });
  await expect(benchReport(args, opts)).rejects.toThrow('authorization ok-1 was already used');
  await appendFile(opts.changesPath, 'final-run authorization: ok-2\n');
  const again = await benchReport(args, { ...opts, env: { PG_TAMIL_FINAL_AUTH: ' ok-2 ' }, now: new Date('2027-01-11T10:00:00Z') });
  expect(await readFile(again, 'utf8')).toContain('Earlier final runs on record: 1.');
});

test('a final run needs the flag, the variable and the recorded authorization', async () => {
  const opts = await ready();
  await expect(benchReport(['--split', 'test', '--edition', edition], opts)).rejects.toThrow('--final');
  await expect(benchReport(args, { ...opts, env: {} })).rejects.toThrow('PG_TAMIL_FINAL_AUTH');
  await expect(benchReport(args, { ...opts, env: { PG_TAMIL_FINAL_AUTH: 'other' } })).rejects.toThrow('final-run authorization');
});

test('a final run is refused until its inputs are frozen and the code is committed', async () => {
  const refused = async (over: Parameters<typeof ready>[0], why: string | RegExp, git = clean) => {
    const opts = await ready(over);
    await expect(benchReport(args, { ...opts, git })).rejects.toThrow(why);
  };
  const auth = 'final-run authorization: ok-1\n';
  await refused({}, 'uncommitted changes', { ...clean, dirty: true });
  await refused({ changes: auth }, 'no "alias freeze: <sha256>" line');
  await refused({ changes: `alias freeze: ${sha('other')}\n${auth}` }, 'differs from the recorded alias freeze');
  // An authorization covers the aliases frozen before it, not a later set.
  await refused({ changes: `${auth}alias freeze: ${sha(aliases)}\n` }, 'after the alias freeze');
  await refused({ changes: `alias freeze: ${sha(aliases)}\n${auth}alias freeze: ${sha('newer')}\n` }, 'differs from the recorded alias freeze');
  // Curating on a held-out song would tune for the test.
  await refused({ test: [label('exact-1', 'S2')] }, 'alias 3: song S2 is in the held-out split');
  await refused({ dev: [label('dev-1', 'S4', { split: 'dev' })] }, 'alias 3: song S2 is not in a dev song family');
});

test('a final run is refused when the held-out labels differ from the frozen split', async () => {
  const opts = await ready();
  await appendFile(join(opts.dir, 'test.jsonl'), '\n');
  await expect(benchReport(args, opts)).rejects.toThrow('differs from the frozen hash');
});

test('an empty alias freeze is allowed', async () => {
  const opts = await ready({ aliases: '' });
  const md = await readFile(await benchReport(args, opts), 'utf8');
  expect(md.slice(md.indexOf('### negative'))).toMatch(/^\| D \| 1 \| 0\.0%/m);
});
