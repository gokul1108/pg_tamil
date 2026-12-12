import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { renderReport, writeReport } from '../src/report.ts';
import { abstain, acceptOf, distractors, mkLabel, mkRun, okLines } from './helpers.ts';

function runs() {
  const labels = [
    mkLabel({ id: 't1', category: 'tanglish', song_family: '1', accept: [acceptOf('1', 1)] }),
    mkLabel({ id: 't2', category: 'tanglish', song_family: '2', accept: [acceptOf('2', 1)] }),
    mkLabel({ id: 'n1', category: 'negative' }),
  ];
  const good = mkRun(
    [
      [labels[0]!, okLines([{ song_number: '1', line_no: 1 }])],
      [labels[1]!, okLines([...distractors(1), { song_number: '2', line_no: 1 }])],
      [labels[2]!, abstain()],
    ],
    'D',
  );
  const bad = mkRun(
    [
      [labels[0]!, okLines(distractors(5))],
      [labels[1]!, okLines(distractors(5))],
      [labels[2]!, okLines(distractors(1))],
    ],
    'C',
  );
  return [bad, good];
}

test('report has a table per category with every run and confidence intervals', () => {
  const md = renderReport(runs());
  expect(md).toMatch(/^## tanglish/m);
  expect(md).toMatch(/^## negative/m);
  expect(md).not.toMatch(/^## exact/m);
  // One row per run in each category table.
  expect(md).toMatch(/^\| D \| 2 \| 50\.0% \[\d+\.\d, \d+\.\d\] \| 100\.0% \[/m);
  expect(md).toMatch(/^\| C \| 2 \| 0\.0% \[0\.0, \d+\.\d\] \|/m);
  expect(md).toContain('false-confident');
});

test('report is deterministic', () => {
  expect(renderReport(runs())).toBe(renderReport(runs()));
});

test('writeReport writes the rendered Markdown, creating directories', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-report-'));
  const path = join(dir, 'nested', 'report.md');
  await writeReport(runs(), path);
  expect(await readFile(path, 'utf8')).toBe(renderReport(runs()));
});
