import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { SystemResult } from '../src/run.ts';
import { fullReport, latestReport, writeFullReport, type Environment } from '../src/fullReport.ts';
import { abstain, acceptOf, mkLabel, mkRun, okLines } from './helpers.ts';

const environment: Environment = {
  generated_at: '2026-12-22T00:00:00.000Z',
  hardware: { cpu: 'Test CPU', cores: 8, memory_gib: 16, platform: 'test' },
  node: 'v24.0.0', postgres: '17.0', locale_gate: { pass: true },
  corpus: { code: 'pilot-edition', revision: '2026-12-01', manifest_sha256: 'corpus-hash', songs_sha256: 'songs-hash' },
  labels_sha256: 'labels-hash', aliases: { approved: 0, sha256: 'alias-hash' },
  bundle_sha256: 'bundle-hash', core_wasm_sha256: 'wasm-hash', git: { sha: 'git-hash', dirty: false },
};
const hit = okLines([{ song_number: '1', line_no: 1 }]);
const labels = [
  mkLabel({ id: 'seen', accept: [acceptOf('1', 1)], alias_served: true }),
  mkLabel({ id: 'new1', accept: [acceptOf('1', 1)] }),
  mkLabel({ id: 'new2', accept: [acceptOf('1', 1)], song_family: '2' }),
  mkLabel({ id: 'neg', category: 'negative' }),
];
const run = (system: string, results: SystemResult[]) => mkRun(labels.map((l, i) => [l, results[i]!]), system);
const runs = [run('A', [abstain(), abstain(), abstain(), abstain()]),
  run('C', [hit, hit, abstain(), abstain()]), run('D', [hit, hit, hit, abstain()])];

test('report contains environment block and alias split sections', () => {
  const { markdown } = fullReport({ runs, split: 'dev', environment });
  for (const hash of ['corpus-hash', 'bundle-hash', 'wasm-hash', 'git-hash', 'labels-hash', 'alias-hash', '17.0', 'Test CPU']) {
    expect(markdown).toContain(hash);
  }
  const unseen = markdown.indexOf('## Unseen queries');
  const alias = markdown.indexOf('## Alias-served queries');
  expect(unseen).toBeGreaterThan(0);
  expect(alias).toBeGreaterThan(unseen);
  // The alias-served label counts only in its own section.
  expect(markdown.slice(unseen, alias)).toMatch(/^\| D \| 2 \| 100\.0%/m);
  expect(markdown.slice(alias)).toMatch(/^\| D \| 1 \| 100\.0%/m);
});

test('compares D with the strongest baseline on unseen labels', () => {
  const { markdown } = fullReport({ runs, split: 'dev', environment });
  expect(markdown).toMatch(/^\| tanglish \| Hit@5 \| D − C \| 2 \| 100\.0% \| 50\.0% \|/m);
});

test('an empty alias group says so', () => {
  const only = runs.map(r => ({ ...r, outcomes: r.outcomes.filter(o => !o.label.alias_served) }));
  expect(fullReport({ runs: only, split: 'dev', environment }).markdown).toContain('No alias-served labels in this split.');
});

test('hit intervals resample song families', () => {
  // Both labels of one family: a clustered interval has zero width, Wilson does not.
  const family = [mkLabel({ id: 'a', accept: [acceptOf('1', 1)] }), mkLabel({ id: 'b', accept: [acceptOf('1', 1)] })];
  const one = mkRun([[family[0]!, hit], [family[1]!, abstain()]], 'D');
  expect(fullReport({ runs: [one], split: 'dev', environment }).markdown).toMatch(/^\| D \| 2 \| 50\.0% \[50\.0, 50\.0\]/m);
});

test('lists labels that got worse than in the previous report', () => {
  const previous = fullReport({ runs, split: 'dev', environment }).data;
  const worse = [runs[0]!, runs[1]!, run('D', [hit, hit, abstain(), hit])];
  const { markdown } = fullReport({ runs: worse, split: 'dev', environment, previous });
  const section = markdown.slice(markdown.indexOf('## Regressions'));
  expect(section).toMatch(/^\| D \| tanglish \| Hit@5 \| 3 \| 100\.0% \| 66\.7% \| new2 \|$/m);
  expect(section).toMatch(/^\| D \| negative \| False-confident rate \| 1 \| 0\.0% \| 100\.0% \| neg \|$/m);
  expect(section).not.toMatch(/^\| C \|/m);
  expect(fullReport({ runs, split: 'dev', environment, previous }).markdown).toContain('No label got worse');
  expect(fullReport({ runs, split: 'dev', environment }).markdown).toContain('No previous report');
});

test('labels edited since the previous report are not compared', () => {
  const previous = fullReport({ runs, split: 'dev', environment }).data;
  const edited = runs.map(r => ({ ...r, outcomes: r.outcomes.map(o => o.label.id === 'new2'
    ? { ...o, label: { ...o.label, query: 'edited' }, result: abstain() } : o) }));
  const { markdown } = fullReport({ runs: edited, split: 'dev', environment, previous });
  expect(markdown).toContain('No label got worse');
  expect(markdown).toContain('3 of 4 labels');
});

test('writes Markdown and data, finds the latest report of the same split and never overwrites', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-full-'));
  expect(await latestReport(dir, 'dev')).toBeUndefined();
  const report = fullReport({ runs, split: 'dev', environment });
  await writeFullReport(report, join(dir, 'full-dev-20261221T000000Z.md'));
  const later = fullReport({ runs, split: 'dev', environment: { ...environment, generated_at: '2026-12-23T00:00:00.000Z' } });
  await writeFullReport(later, join(dir, 'full-dev-20261223T000000Z.md'));
  await writeFile(join(dir, 'full-test-20261224T000000Z.json'), '{}');
  expect(await readFile(join(dir, 'full-dev-20261221T000000Z.md'), 'utf8')).toBe(report.markdown);
  expect(await latestReport(dir, 'dev')).toEqual(later.data);
  await expect(writeFullReport(report, join(dir, 'full-dev-20261221T000000Z.md'))).rejects.toThrow('EEXIST');
  expect(await latestReport(join(dir, 'missing'), 'dev')).toBeUndefined();
});

test('a failed write leaves nothing behind and stray files are not taken for reports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-full-'));
  const report = fullReport({ runs, split: 'dev', environment });
  // The sidecar name is taken, so the second half of the publication fails.
  await writeFile(join(dir, 'full-dev-20261221T000000Z.json'), 'taken');
  await expect(writeFullReport(report, join(dir, 'full-dev-20261221T000000Z.md'))).rejects.toThrow('EEXIST');
  expect(await readdir(dir)).toEqual(['full-dev-20261221T000000Z.json']);

  const clean = await mkdtemp(join(tmpdir(), 'pg-tamil-full-'));
  await writeFullReport(report, join(clean, 'full-dev-20261221T000000Z.md'));
  await writeFile(join(clean, 'full-dev-notes.json'), 'not a report');
  expect(await latestReport(clean, 'dev')).toEqual(report.data);
  await writeFullReport({ ...report, data: { ...report.data, split: 'test' } }, join(clean, 'full-dev-20261222T000000Z.md'));
  await expect(latestReport(clean, 'dev')).rejects.toThrow('split');
});

test('sections of the caller come before the environment, which records a final run', () => {
  const final = { authorization: 'ok-1', labels_file_sha256: 'a', aliases_file_sha256: 'b' };
  const report = fullReport({ runs, split: 'test', environment: { ...environment, final }, sections: ['## Gate table'] });
  expect(report.markdown.indexOf('## Gate table')).toBeLessThan(report.markdown.indexOf('## Environment'));
  expect(report.data.environment.final).toEqual(final);
});

test('reads a report written before the core hash was recorded', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-full-'));
  const { core_wasm_sha256: _, ...old } = environment;
  await writeFullReport(fullReport({ runs, split: 'dev', environment: old }), join(dir, 'full-dev-20261221T000000Z.md'));
  expect((await latestReport(dir, 'dev'))?.environment).toEqual(old);
});
