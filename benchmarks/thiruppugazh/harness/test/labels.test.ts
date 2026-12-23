import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_CHANGES_PATH, DEFAULT_LABELS_DIR, LabelSchema, labelsPath, loadLabels, loadSplit, type Label } from '../src/labels.ts';
import { acceptOf, mkLabel } from './helpers.ts';

/** The example label line from contracts.md C17, verbatim. */
const C17_EXAMPLE = {
  id: 'q0001',
  query: 'muthai tharu pathi',
  category: 'tanglish',
  split: 'dev',
  song_family: '6',
  edition_code: 'pilot-edition',
  edition_revision: '2026-12-01',
  accept: [{ song_number: '6', line_no: 1, spans: [{ start: 0, end: 19, unit: 'utf16' }] }],
  accept_song: null,
  confusable: [],
  annotator: 'r03',
  review: {
    state: 'approved',
    votes: [
      { reviewer: 'r01', verdict: 'accept' },
      { reviewer: 'r02', verdict: 'accept' },
    ],
  },
  alias_served: false,
};

type Obj = Record<string, unknown>;
const label = (over: Obj = {}): Obj => ({ ...structuredClone(C17_EXAMPLE), ...over });

let dir: string;
let noAuthChanges: string;
const noEnv = { env: {} as Record<string, string | undefined> };

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pg-tamil-labels-'));
  noAuthChanges = join(dir, 'changes.md');
  await writeFile(noAuthChanges, '# Change requests\n\n## CR-1\n- nothing about final runs\n');
});

async function file(name: string, rows: Obj[], raw = ''): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, rows.map((r) => JSON.stringify(r)).join('\n') + '\n' + raw);
  return path;
}

describe('schema (C17)', () => {
  test('loads the C17 example label', async () => {
    const labels = await loadLabels(await file('dev.jsonl', [label()]), { ...noEnv, changesPath: noAuthChanges });
    expect(labels).toHaveLength(1);
    expect(labels[0]).toEqual(C17_EXAMPLE);
  });

  test('skips blank lines', async () => {
    const path = await file('dev.jsonl', [label(), label({ id: 'q0002' })], '\n  \n');
    expect(await loadLabels(path, { ...noEnv, changesPath: noAuthChanges })).toHaveLength(2);
  });

  test('label with unit other than utf16 is rejected', async () => {
    const bad = label({ accept: [{ song_number: '6', line_no: 1, spans: [{ start: 0, end: 55, unit: 'byte' }] }] });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/line 1/);
  });

  test('span without a unit is rejected', async () => {
    const bad = label({ accept: [{ song_number: '6', line_no: 1, spans: [{ start: 0, end: 19 }] }] });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow();
  });

  test('span with end before start is rejected', async () => {
    const bad = label({ accept: [{ song_number: '6', line_no: 1, spans: [{ start: 5, end: 2, unit: 'utf16' }] }] });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow();
  });

  test('unknown category is rejected', async () => {
    const path = await file('dev.jsonl', [label(), label({ id: 'q2', category: 'fuzzy' })]);
    await expect(loadLabels(path, { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/line 2/);
  });

  test('missing field is rejected', async () => {
    const bad = label();
    delete bad.alias_served;
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow();
  });

  test('negative label must have empty accept', async () => {
    const bad = label({ id: 'n1', category: 'negative', song_family: 'neg-n1' });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/accept/);
  });

  test('negative label must be its own family neg-<id>', async () => {
    const bad = label({ id: 'n1', category: 'negative', song_family: '6', accept: [] });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/neg-n1/);
    const good = label({ id: 'n1', category: 'negative', song_family: 'neg-n1', accept: [] });
    expect(await loadLabels(await file('dev2.jsonl', [good]), { ...noEnv, changesPath: noAuthChanges })).toHaveLength(1);
  });

  test('cross_line label must set accept_song', async () => {
    const bad = label({ category: 'cross_line' });
    await expect(loadLabels(await file('dev.jsonl', [bad]), { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/accept_song/);
    const good = label({ category: 'cross_line', accept: [], accept_song: { song_number: '6', supporting_lines: [1, 2] } });
    expect(await loadLabels(await file('dev2.jsonl', [good]), { ...noEnv, changesPath: noAuthChanges })).toHaveLength(1);
  });

  test('invalid JSON is rejected with its line number', async () => {
    const path = await file('dev.jsonl', [label()], '{not json\n');
    await expect(loadLabels(path, { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/line 2/);
  });

  test('an error never repeats the text of a broken line', async () => {
    const path = await file('dev.jsonl', [label()], 'secret words\n');
    await expect(loadLabels(path, { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/line 2: invalid JSON$/);
  });

  test('bytes with another hash are refused before they are parsed', async () => {
    const opts = { ...noEnv, changesPath: noAuthChanges };
    const broken = await file('dev.jsonl', [label()], '{not json\n');
    await expect(loadLabels(broken, { ...opts, sha256: 'f'.repeat(64) })).rejects.toThrow(/differs from the frozen hash/);
    const good = await file('dev2.jsonl', [label()]);
    const sha256 = createHash('sha256').update(await readFile(good)).digest('hex');
    expect(await loadLabels(good, { ...opts, sha256 })).toHaveLength(1);
  });

  test('duplicate ids are rejected', async () => {
    const path = await file('dev.jsonl', [label(), label()]);
    await expect(loadLabels(path, { ...noEnv, changesPath: noAuthChanges })).rejects.toThrow(/q0001/);
  });
});

describe('CR-10 review and confusable shapes', () => {
  const opts = { ...noEnv, changesPath: noAuthChanges };
  test('rejects an unknown review state and verdict', async () => {
    const bad1 = label({ review: { state: 'pending', votes: C17_EXAMPLE.review.votes } });
    await expect(loadLabels(await file('dev.jsonl', [bad1]), opts)).rejects.toThrow(/review\.state/);
    const bad2 = label({ review: { state: 'approved', votes: [{ reviewer: 'r01', verdict: 'yes' }, { reviewer: 'r02', verdict: 'accept' }] } });
    await expect(loadLabels(await file('dev.jsonl', [bad2]), opts)).rejects.toThrow(/verdict/);
  });

  test('rejects more than two votes, repeat reviewers and self-review', async () => {
    const v = (reviewer: string) => ({ reviewer, verdict: 'accept' });
    for (const votes of [[v('r01'), v('r02'), v('r04')], [v('r01'), v('r01')], [v('r01'), v('r03')]]) {
      const bad = label({ review: { state: 'approved', votes } });
      await expect(loadLabels(await file('dev.jsonl', [bad]), opts)).rejects.toThrow(/review\.votes/);
    }
  });

  test('confusable holds distinct line keys that are not accepted', async () => {
    const ok = label({ confusable: [{ song_number: '7', line_no: 2 }] });
    expect(await loadLabels(await file('dev.jsonl', [ok]), opts)).toHaveLength(1);
    for (const confusable of [
      [{ song_number: '6', line_no: 1 }],
      [{ song_number: '7', line_no: 2 }, { song_number: '7', line_no: 2 }],
      ['6:1'],
    ]) {
      const bad = label({ confusable });
      await expect(loadLabels(await file('dev.jsonl', [bad]), opts)).rejects.toThrow(/confusable/);
    }
  });

  test('requireEligible: false loads working labels in any review state', async () => {
    const proposed = label({ review: { state: 'proposed', votes: [] } });
    const labels = await loadLabels(await file('working.jsonl', [proposed]), { ...opts, requireEligible: false });
    expect(labels[0]?.review.state).toBe('proposed');
  });

  test('evaluation files hold only approved, double-reviewed labels', async () => {
    const proposed = label({ review: { state: 'proposed', votes: [] } });
    await expect(loadLabels(await file('dev.jsonl', [proposed]), opts)).rejects.toThrow(/evaluation-eligible/);
    const oneVote = label({ review: { state: 'approved', votes: [C17_EXAMPLE.review.votes[0]] } });
    await expect(loadLabels(await file('dev.jsonl', [oneVote]), opts)).rejects.toThrow(/evaluation-eligible/);
  });
});

describe('held-out guard', () => {
  test('loadLabels refuses test split without recorded authorization', async () => {
    const path = await file('heldout.jsonl', [label({ split: 'test' })]);
    // No env variable at all.
    await expect(loadLabels(path, { env: {}, changesPath: noAuthChanges })).rejects.toThrow(/PG_TAMIL_FINAL_AUTH/);
    // Env variable set, but changes.md records no such authorization.
    await expect(loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: 'G8-001' }, changesPath: noAuthChanges })).rejects.toThrow(
      /final-run authorization/,
    );
  });

  test('refuses a file named test.jsonl even if its labels say dev', async () => {
    const path = await file('test.jsonl', [label()]);
    await expect(loadLabels(path, { env: {}, changesPath: noAuthChanges })).rejects.toThrow(/held-out/);
  });

  test('refuses a case variant of test.jsonl', async () => {
    const path = await file('TEST.jsonl', [label()]);
    await expect(loadLabels(path, { env: {}, changesPath: noAuthChanges })).rejects.toThrow(/held-out/);
  });

  test('refuses a symlink that points at test.jsonl', async () => {
    const target = await file('test.jsonl', [label()]);
    const link = join(dir, 'innocent.jsonl');
    await symlink(target, link);
    await expect(loadLabels(link, { env: {}, changesPath: noAuthChanges })).rejects.toThrow(/held-out/);
  });

  test('refuses when the recorded id differs from the env value', async () => {
    const changes = join(dir, 'changes-auth.md');
    await writeFile(changes, '## CR-9\n\nfinal-run authorization: G8-002\n');
    const path = await file('test.jsonl', [label({ split: 'test' })]);
    await expect(loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: 'G8-001' }, changesPath: changes })).rejects.toThrow();
    await expect(loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: 'G8-00' }, changesPath: changes })).rejects.toThrow();
    await expect(loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: '' }, changesPath: changes })).rejects.toThrow();
  });

  test('loads the test split with a matching recorded authorization', async () => {
    const changes = join(dir, 'changes-auth.md');
    await writeFile(changes, '## CR-9 · Final run\n\n- final-run authorization: G8-001\n- final-run authorization: G8-002\n');
    const path = await file('test.jsonl', [label({ split: 'test' })]);
    const labels = await loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: 'G8-002' }, changesPath: changes });
    expect(labels[0]?.split).toBe('test');
  });

  test('a missing changes file refuses the test split', async () => {
    const path = await file('test.jsonl', [label({ split: 'test' })]);
    await expect(
      loadLabels(path, { env: { PG_TAMIL_FINAL_AUTH: 'G8-001' }, changesPath: join(dir, 'missing.md') }),
    ).rejects.toThrow();
  });

  test('the default changes path is specs/changes.md at the repository root', () => {
    expect(basename(DEFAULT_CHANGES_PATH)).toBe('changes.md');
    expect(basename(dirname(DEFAULT_CHANGES_PATH))).toBe('specs');
    expect(existsSync(DEFAULT_CHANGES_PATH)).toBe(true);
    expect(existsSync(join(dirname(DEFAULT_CHANGES_PATH), 'contracts.md'))).toBe(true);
  });

  test('labelsPath builds <labels dir>/<split>.jsonl', () => {
    expect(labelsPath('dev')).toBe(join(DEFAULT_LABELS_DIR, 'dev.jsonl'));
    expect(labelsPath('test', '/tmp/x')).toBe(join('/tmp/x', 'test.jsonl'));
    expect(DEFAULT_LABELS_DIR.endsWith(join('benchmarks', 'thiruppugazh', 'labels'))).toBe(true);
  });
});

test('a label cannot accept the same line twice', () => {
  const label = mkLabel({ id: 'a', accept: [acceptOf('1', 1), acceptOf('1', 1)] });
  expect(LabelSchema.safeParse(label).success).toBe(false);
  expect(LabelSchema.safeParse({ ...label, accept: [acceptOf('1', 1), acceptOf('1', 2)] }).success).toBe(true);
});

describe('loadSplit', () => {
  const approved = (over: Partial<Label> & Pick<Label, 'id'>) => mkLabel({
    accept: [acceptOf('1', 1)], ...over,
    review: { state: 'approved', votes: [{ reviewer: 'r1', verdict: 'accept' }, { reviewer: 'r2', verdict: 'accept' }] },
  });
  async function splitDir(split: 'dev' | 'test', labels: Label[]) {
    const dir = await mkdtemp(join(tmpdir(), 'pg-tamil-split-'));
    await writeFile(join(dir, `${split}.jsonl`), labels.map(l => JSON.stringify(l)).join('\n'));
    return dir;
  }

  test('reads the named split', async () => {
    const dir = await splitDir('dev', [approved({ id: 'a' })]);
    expect((await loadSplit('dev', { dir })).map(l => l.id)).toEqual(['a']);
  });

  test('the test split needs both --final and a recorded authorization', async () => {
    const dir = await splitDir('test', [approved({ id: 'a', split: 'test' })]);
    const changesPath = join(dir, 'changes.md');
    await writeFile(changesPath, 'final-run authorization: ok-1\n');
    const env = { PG_TAMIL_FINAL_AUTH: 'ok-1' };
    await expect(loadSplit('test', { dir, env, changesPath })).rejects.toThrow('--final');
    await expect(loadSplit('test', { dir, env: {}, changesPath, final: true })).rejects.toThrow('PG_TAMIL_FINAL_AUTH');
    expect(await loadSplit('test', { dir, env, changesPath, final: true })).toHaveLength(1);
  });

  test('a dev file linked to held-out data is refused even with an authorization in the environment', async () => {
    const dir = await splitDir('test', [approved({ id: 'a', split: 'test' })]);
    const changesPath = join(dir, 'changes.md');
    await writeFile(changesPath, 'final-run authorization: ok-1\n');
    await symlink(join(dir, 'test.jsonl'), join(dir, 'dev.jsonl'));
    await expect(loadSplit('dev', { dir, env: { PG_TAMIL_FINAL_AUTH: 'ok-1' }, changesPath })).rejects.toThrow('held-out');
  });

  test('refuses --final on dev, an empty split and labels of another split', async () => {
    const dir = await splitDir('dev', [approved({ id: 'a' })]);
    await expect(loadSplit('dev', { dir, final: true })).rejects.toThrow('--final');
    await expect(loadSplit('dev', { dir: await splitDir('dev', []) })).rejects.toThrow('no labels');
    await expect(loadSplit('dev', { dir: await splitDir('dev', [approved({ id: 'a', split: 'test' })]) })).rejects.toThrow('held-out');
  });
});
