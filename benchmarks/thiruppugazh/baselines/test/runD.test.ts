import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { parseManifest } from '@pg-tamil/importer/source';
import { compare } from '../src/compare.ts';
import { withEdition } from '../src/edition.ts';
import { benchReport } from '../src/fullReport.ts';

const fixture = (path: string) => fileURLToPath(new URL(`../../../../fixtures/${path}`, import.meta.url));
const edition = fixture('editions/sample');

function label(over: Partial<Label> & Pick<Label, 'id' | 'query' | 'category'>): Label {
  return {
    split: 'dev', song_family: '6', edition_code: 'pilot-edition', edition_revision: '2026-12-01',
    accept: [{ song_number: '6', line_no: 1, spans: [] }], accept_song: null, confusable: [], annotator: 'fixture',
    review: { state: 'approved', votes: [{ reviewer: 'r1', verdict: 'accept' }, { reviewer: 'r2', verdict: 'accept' }] },
    alias_served: false, ...over,
  };
}
const labels = [
  label({ id: 'tanglish-1', query: 'muthai tharu pathi', category: 'tanglish' }),
  label({ id: 'typo-1', query: 'திருனகை', category: 'typo' }),
  label({ id: 'exact-1', query: 'பத்தித் திருநகை', category: 'exact' }),
  label({ id: 'negative-1', query: 'zzzzqq', category: 'negative', accept: [], song_family: 'neg-negative-1' }),
];
async function workspace(split: 'dev' | 'test' = 'dev', rows = labels) {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-bench-'));
  await writeFile(join(dir, `${split}.jsonl`), rows.map(l => JSON.stringify(l)).join('\n'));
  return dir;
}

test('runD answers plan-table queries at rank 1 where expected', async () => {
  const cases = (await readFile(fixture('search/plan-table.jsonl'), 'utf8')).trim().split('\n').map(l => JSON.parse(l));
  await withEdition(await parseManifest(edition), ['D'], async ({ systems: [d] }) => {
    expect(d!.name).toBe('D');
    for (const c of cases) {
      const r = await d!.search(c.query);
      expect(r.status, c.query).toBe(c.expect_status ?? 'ok');
      if (c.expect_first) {
        expect(r.lines[0], c.query).toMatchObject(c.expect_first);
        expect(r.candidates, c.query).toContainEqual(c.expect_first);
      }
      if (c.expect_no_results) expect(r.lines).toEqual([]);
      if (c.expect_song) {
        const { song_number, supporting_lines } = c.expect_song;
        expect(r.songs[0]).toMatchObject({ song_number, supporting_lines });
      }
    }
  });
});

test('runD keeps candidates when it abstains', async () => {
  await withEdition(await parseManifest(edition), ['D'], async ({ systems: [d] }) => {
    const r = await d!.search('பெருமாளே');
    expect(r).toMatchObject({ status: 'no_confident_match', lines: [], songs: [] });
    expect(r.candidates.length).toBeGreaterThan(0);
  });
});

test('bench:compare refuses test split without --final and authorization', async () => {
  const dir = await workspace('test', [{ ...labels[0]!, split: 'test', song_family: '7' }]);
  const out = join(dir, 'out.md');
  const args = ['--runs', 'C,D', '--split', 'test', '--edition', edition, '--out', out];
  const changesPath = join(dir, 'changes.md');
  await writeFile(changesPath, 'no authorization here\n');
  const opts = { dir, changesPath, env: { PG_TAMIL_FINAL_AUTH: 'made-up' } };
  await expect(compare(args, opts)).rejects.toThrow('--final');
  await expect(compare([...args, '--final'], { ...opts, env: {} })).rejects.toThrow('PG_TAMIL_FINAL_AUTH');
  await expect(compare([...args, '--final'], opts)).rejects.toThrow('final-run authorization');
  expect(await readdir(dir)).not.toContain('out.md');
});

test('an authorized final run is refused until the frozen aliases can be loaded', async () => {
  const dir = await workspace('test', [{ ...labels[0]!, split: 'test', song_family: '7' }]);
  const changesPath = join(dir, 'changes.md');
  await writeFile(changesPath, 'final-run authorization: ok-1\n');
  const opts = { dir, changesPath, env: { PG_TAMIL_FINAL_AUTH: 'ok-1' } };
  const args = ['--split', 'test', '--final', '--edition', edition];
  await expect(compare(['--runs', 'C,D', ...args, '--out', join(dir, 'x.md')], opts)).rejects.toThrow('frozen aliases');
  await expect(benchReport(args, { ...opts, reportsDir: join(dir, 'reports') })).rejects.toThrow('frozen aliases');
  expect((await readdir(dir)).sort()).toEqual(['changes.md', 'test.jsonl']);
});

test('--g3 reads the reader submissions and measures each one', async () => {
  const dir = await workspace();
  const csv = join(dir, 'g3.csv');
  await writeFile(csv, 'query,intended_song_number,intended_line_no,category,annotator\nmuthai tharu pathi,6,1,tanglish,r1\nmuththai tharu,6,1,tanglish,r2\n');
  const out = join(dir, 'g3.md');
  await compare(['--runs', 'C,D', '--split', 'dev', '--edition', edition, '--g3', csv, '--out', out], { dir });
  expect(await readFile(out, 'utf8')).toMatch(/opening-line.*\| Not met \|.*1 of 2 G3 spellings/);
});

test('bench:compare reports metrics, paired differences and every G4 criterion', async () => {
  const dir = await workspace();
  const out = join(dir, 'reports', 'compare.md');
  await compare(['--runs', 'C,D', '--split', 'dev', '--edition', edition, '--out', out], { dir });
  const md = await readFile(out, 'utf8');
  expect(md).toContain('Systems: C, D.');
  expect(md).toMatch(/^\| D \| 1 \| 100\.0% \[/m);
  expect(md).toMatch(/^\| typo \| Hit@5 \| D − C \| 1 \|/m);
  // One label per class is far below the minima, so nothing can be met.
  expect(md.match(/\| Not met \|/g)).toHaveLength(7);
  expect(md).not.toContain('| Met |');
  await expect(compare(['--runs', 'C,D', '--split', 'dev', '--edition', edition, '--out', out], { dir }))
    .rejects.toThrow('EEXIST');
});

test('bench:compare rejects unknown runs, repeated runs and labels of another edition', async () => {
  const dir = await workspace();
  const args = (runs: string) => ['--runs', runs, '--split', 'dev', '--edition', edition, '--out', join(dir, 'x.md')];
  await expect(compare(args('C,Z'), { dir })).rejects.toThrow('--runs');
  await expect(compare(args('D,D'), { dir })).rejects.toThrow('--runs');
  const other = await workspace('dev', [{ ...labels[0]!, edition_revision: 'other' }]);
  await expect(compare(args('C,D'), { dir: other })).rejects.toThrow('edition_revision');
});

test('bench:report covers all runs and compares with the previous report', async () => {
  const dir = await workspace();
  const reportsDir = join(dir, 'reports');
  const args = ['--split', 'dev', '--edition', edition];
  const first = await benchReport(args, { dir, reportsDir, now: new Date('2026-12-22T10:00:00Z') });
  expect(first).toBe(join(reportsDir, 'full-dev-20261222T100000Z.md'));
  const md = await readFile(first, 'utf8');
  expect(md).toContain('Systems: A, B, C, D.');
  expect(md).toContain('No previous report');
  const data = JSON.parse(await readFile(first.replace(/md$/, 'json'), 'utf8'));
  expect(data.environment).toMatchObject({
    locale_gate: { pass: true }, aliases: { approved: 0 }, postgres: expect.stringMatching(/^\d+/),
    corpus: { code: 'pilot-edition', manifest_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
    bundle_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), git: { sha: expect.stringMatching(/^[0-9a-f]{40}$/) },
  });
  expect(md + JSON.stringify(data)).not.toContain('postgres://');
  const second = await benchReport(args, { dir, reportsDir, now: new Date('2026-12-22T11:00:00Z') });
  expect(await readFile(second, 'utf8')).toContain('No label got worse');
  await expect(benchReport(['--split', 'test', '--edition', edition], { dir, reportsDir })).rejects.toThrow('--final');
});
