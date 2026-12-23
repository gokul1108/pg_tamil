import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest } from '@pg-tamil/importer/source';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { canonicalJsonl, fromCsv } from '../src/fromCsv.ts';
import { validateFile, validateLabels } from '../src/validate.ts';

const edition = fileURLToPath(new URL('../../../../../fixtures/editions/sample', import.meta.url));
const header = 'query,intended_song_number,intended_line_no,category,annotator';
const first = { song_number: '6', line_no: 1 };
const second = { song_number: '6', line_no: 2 };
const votes = [
  { reviewer: 'r01', verdict: 'accept' },
  { reviewer: 'r02', verdict: 'reject' },
];
const proposal = {
  id: 'q0001',
  query: 'muthai tharu pathi',
  category: 'tanglish',
  split: 'dev',
  song_family: '6',
  edition_code: 'pilot-edition',
  edition_revision: '2026-12-01',
  accept: [{ ...first, spans: [] }],
  accept_song: null,
  confusable: [],
  annotator: 'r03',
  review: { state: 'proposed', votes: [] },
  alias_served: false,
};

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'label-tools-'));
  vi.stubEnv('PG_TAMIL_FINAL_AUTH', undefined);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

async function csv(rows: string, columns = header) {
  const path = join(dir, 'input.csv');
  await writeFile(path, columns + '\r\n' + rows + '\r\n');
  return fromCsv(path, edition);
}

async function validate(rows: unknown[], name = 'working.jsonl') {
  const path = join(dir, name);
  await writeFile(path, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  return validateFile(path, edition);
}

test('csv row converts to C17 label with natural keys', async () => {
  expect(await csv('muthai tharu pathi,6,1,tanglish,r03')).toEqual([proposal]);
});

test('unknown song_number fails validation against the imported edition', async () => {
  const accept = [{ song_number: 'missing', line_no: 1, spans: [] }];
  await expect(validate([{ ...proposal, accept }])).rejects.toThrow(/song_number.*missing/);
  await expect(csv('query,missing,1,exact,r03')).rejects.toThrow(/song_number.*missing/);
});

test('duplicate query within same song family is flagged', async () => {
  const other = { ...proposal, id: 'q0002', annotator: 'r04' };
  await expect(validate([proposal, other])).rejects.toThrow(/duplicate query/);
  await expect(csv('query,6,1,exact,r03\r\nquery,6,2,partial,r04')).rejects.toThrow(/duplicate query/);
  expect(await csv('query,6,1,exact,r03\r\nquery,S2,1,partial,r04')).toHaveLength(2);
});

test('canonical serialization is stable', async () => {
  const labels = await csv('muthai tharu pathi,6,1,tanglish,r03\r\nno match,,,negative,r03');
  const jsonl = canonicalJsonl(labels);
  expect(jsonl.split('\n')).toEqual([
    '{"accept":[{"line_no":1,"song_number":"6","spans":[]}],"accept_song":null,"alias_served":false,"annotator":"r03","category":"tanglish","confusable":[],"edition_code":"pilot-edition","edition_revision":"2026-12-01","id":"q0001","query":"muthai tharu pathi","review":{"state":"proposed","votes":[]},"song_family":"6","split":"dev"}',
    '{"accept":[],"accept_song":null,"alias_served":false,"annotator":"r03","category":"negative","confusable":[],"edition_code":"pilot-edition","edition_revision":"2026-12-01","id":"q0002","query":"no match","review":{"state":"proposed","votes":[]},"song_family":"neg-q0002","split":"dev"}',
    '',
  ]);
  expect(canonicalJsonl(labels.map(({ split, ...rest }) => ({ split, ...rest })))).toBe(jsonl);
});

test('CSV preserves quoted text, explicit ids and cross-line supporting lines', async () => {
  const labels = await csv('"பள்ளி, ""x""\r\ny",S2,1|2,cross_line,r03,a1', header + ',id');
  expect(labels).toEqual([{
    ...proposal, id: 'a1', query: 'பள்ளி, "x"\r\ny', category: 'cross_line', song_family: 'S2',
    accept: [], accept_song: { song_number: 'S2', supporting_lines: [1, 2] },
  }]);
  expect(canonicalJsonl(labels).split('\n')).toHaveLength(2);
});

test('CSV rejects unsupported columns, malformed keys, negative targets and duplicate ids', async () => {
  await expect(csv('a,6,1,exact,r03,dev', header + ',split')).rejects.toThrow(/header/);
  await expect(csv('a,6,1,exact,r03', header.replace('annotator', '"annotator,id"'))).rejects.toThrow(/header/);
  await expect(csv('a,6,1.5,exact,r03')).rejects.toThrow(/line_no/);
  await expect(csv('a,6,1,negative,r03')).rejects.toThrow(/negative/);
  await expect(csv('a,6,1,exact,r03,x\r\nb,6,1,exact,r03,x', header + ',id')).rejects.toThrow(/duplicate label id/);
});

test('validation uses the harness schema and unique id checks', async () => {
  await expect(validate([proposal, proposal])).rejects.toThrow(/duplicate label id/);
  await expect(validate([{ ...proposal, category: 'other' }])).rejects.toThrow(/category/);
  await expect(validate([{ ...proposal, category: 'negative' }])).rejects.toThrow(/accept/);
  await expect(validate([{ ...proposal, category: 'negative', accept: [] }])).rejects.toThrow(/neg-q0001/);
  await expect(validate([{ ...proposal, category: 'cross_line' }])).rejects.toThrow(/accept_song/);
});

test.each([
  [{ edition_code: 'wrong' }, /edition_code/],
  [{ edition_revision: 'wrong' }, /edition_revision/],
  [{ accept: [{ ...first, line_no: 4, spans: [] }] }, /line_no/],
  [{ accept_song: { song_number: 'missing', supporting_lines: [] } }, /song_number/],
  [{ accept_song: { song_number: 'S2', supporting_lines: [3] } }, /supporting_lines/],
  [{ confusable: [{ line_no: 1 }] }, /confusable/],
  [{ confusable: [{ ...second, line_no: 4 }] }, /line_no/],
  [{ confusable: [second], accept_song: { song_number: '6', supporting_lines: [2] } }, /confusable/],
  [{ confusable: [first] }, /confusable/],
  [{ confusable: [second, second] }, /duplicate/],
  [{ review: { state: 'unknown', votes } }, /state/],
  [{ review: { state: 'approved', votes: [{ reviewer: 'r01', verdict: 'maybe' }] } }, /verdict/],
  [{ review: { state: 'disputed', votes: [votes[0], votes[0]] } }, /reviewer/],
  [{ review: { state: 'proposed', votes: [...votes, { reviewer: 'r04', verdict: 'accept' }] } }, /votes/],
  [{ review: { state: 'rejected', votes }, annotator: 'r02' }, /annotator/],
] as const)('rejects invalid working label %j', async (fields, error) => {
  await expect(validate([{ ...proposal, ...fields }])).rejects.toThrow(error);
});

test('only evaluation files require approval and two votes, including through a symlink', async () => {
  for (const state of ['proposed', 'approved', 'disputed', 'rejected']) {
    await validate([{ ...proposal, review: { state, votes: [] } }]);
  }
  const approved = { ...proposal, confusable: [second], review: { state: 'approved', votes } };
  await validate([approved], 'dev.jsonl');
  await expect(validate([{ ...proposal, review: { state: 'disputed', votes } }], 'DEV.jsonl')).rejects.toThrow(/approved/);
  await expect(validate([{ ...proposal, review: { state: 'approved', votes: [votes[0]] } }], 'dev.jsonl')).rejects.toThrow(/two votes/);
  const alias = join(dir, 'alias.jsonl');
  await symlink(join(dir, 'dev.jsonl'), alias);
  await expect(validateFile(alias, edition)).rejects.toThrow(/two votes/);
});

test('song family 6 stays in dev', async () => {
  const labels = await csv('query,6,1,exact,r03');
  const manifest = await parseManifest(edition);
  expect(() => validateLabels([{ ...labels[0]!, split: 'test' }], manifest)).toThrow(/family 6/);
});

test('held-out filenames, aliases and disguised test rows cannot bypass the guard', async () => {
  await expect(validateFile(join(dir, 'TEST.jsonl'), edition)).rejects.toThrow(/held-out/);
  await expect(fromCsv(join(dir, 'missing', 'TEST.jsonl'), edition)).rejects.toThrow(/held-out/);
  const path = join(dir, 'test.jsonl');
  await mkdir(path);
  const link = join(dir, 'input.csv');
  await symlink(path, link);
  await expect(validateFile(link, edition)).rejects.toThrow(/held-out/);
  await expect(fromCsv(link, edition)).rejects.toThrow(/held-out/);
  await expect(validate([{ ...proposal, split: 'test' }])).rejects.toThrow(/held-out/);
});

test('a label id is an opaque code, because reports print it', async () => {
  await expect(csv('பத்தி,6,1,exact,r03,பத்தி', header + ',id')).rejects.toThrow(/label id/);
  await expect(csv('muruga,6,1,tanglish,r03,muruga', header + ',id')).rejects.toThrow(/label id/);
  await expect(csv('muruga,6,1,tanglish,r03,tanglish-1', header + ',id')).resolves.toHaveLength(1);
});
