import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { baselines } from '../src/cli.ts';

const edition = fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url));
const label = (id: string, song: string): Label => ({
  id, query: `query ${id}`, category: 'exact', split: 'dev', song_family: song,
  edition_code: 'pilot-edition', edition_revision: '2026-12-01',
  accept: [{ song_number: song, line_no: 1, spans: [] }], accept_song: null, confusable: [], annotator: 'fixture',
  review: { state: 'approved', votes: [{ reviewer: 'r1', verdict: 'accept' }, { reviewer: 'r2', verdict: 'accept' }] },
  alias_served: false,
});
const jsonl = (rows: Label[]) => rows.map(row => JSON.stringify(row) + '\n').join('');

test('bench:baselines refuses held-out labels in a working file, which still marks them as dev', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-cli-'));
  const working = join(dir, 'working.jsonl');
  await writeFile(working, jsonl([label('a', 'S2'), label('b', 'S3')]));
  const args = (labels: string, out: string) => ['--edition', edition, '--labels', labels, '--out', join(dir, out)];
  await baselines(args(working, 'before.md'), dir);

  await writeFile(join(dir, 'dev.jsonl'), jsonl([label('a', 'S2')]));
  await writeFile(join(dir, 'test.sha256'), `${'a'.repeat(64)}  test.jsonl\n`);
  await expect(baselines(args(working, 'after.md'), dir)).rejects.toThrow('b: song family S3 is not in the frozen dev split');
  await baselines(args(join(dir, 'dev.jsonl'), 'dev.md'), dir);
  expect((await readdir(dir)).sort()).toEqual(['before.md', 'dev.jsonl', 'dev.md', 'test.sha256', 'working.jsonl']);
});
