import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { assignFamilies, evaluateSeed, splitFile, splitLabels, SplitError } from '../src/split.ts';
import { ample, dataset, jsonl, label, songNumbers, writeEdition } from './splitFixtures.ts';

// The C17 split minima, copied from contracts.md rather than imported.
const C17_MINIMA = {
  tanglish: { dev: 150, test: 100 },
  typo: { dev: 120, test: 100 },
  negative: { dev: 100, test: 80 },
  exact: { dev: 50, test: 40 },
} as const;

const seeds = Array.from({ length: 100 }, (_, i) => 42 + i);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'label-split-'));
  vi.stubEnv('PG_TAMIL_FINAL_AUTH', undefined);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const familiesOf = (labels: readonly Label[]) => new Set(labels.map(l => l.song_family));
const count = (labels: readonly Label[], category: string) => labels.filter(l => l.category === category).length;

test('split keeps every song_family in one split', () => {
  const labels = ample();
  const result = splitLabels(labels);
  const dev = familiesOf(result.dev);
  const test = familiesOf(result.test);
  expect([...dev].filter(family => test.has(family))).toEqual([]);
  expect(result.dev.every(l => l.split === 'dev')).toBe(true);
  expect(result.test.every(l => l.split === 'test')).toBe(true);
  // Every eligible label lands in exactly one split, in input order.
  const ids = labels.map(l => l.id);
  expect([...result.dev, ...result.test].map(l => l.id).sort()).toEqual([...ids].sort());
  expect(result.dev.map(l => l.id)).toEqual(ids.filter(id => result.dev.some(l => l.id === id)));

  // Each seed assigns whole families, and the assignment ignores input order.
  const families = [...familiesOf(labels)];
  for (const seed of seeds) {
    const assignment = assignFamilies(families, seed);
    expect([...assignment.keys()].sort()).toEqual([...families].sort());
    expect(assignFamilies([...families].reverse(), seed)).toEqual(assignment);
  }
});

test('family 6 is always dev', () => {
  const families = [...familiesOf(ample())];
  for (const seed of seeds) expect(assignFamilies(families, seed).get('6')).toBe('dev');
  // Even with three families, where exactly one goes to test.
  for (const seed of seeds) expect(assignFamilies(['6', 'S001', 'S002'], seed).get('6')).toBe('dev');
  const result = splitLabels(ample());
  expect(result.dev.filter(l => l.song_family === '6').length).toBeGreaterThan(0);
  expect(result.test.filter(l => l.song_family === '6')).toEqual([]);
});

test('about 40% of families go to test', () => {
  const families = [...familiesOf(ample())];
  const assignments = new Set<string>();
  for (const seed of seeds) {
    const assignment = assignFamilies(families, seed);
    const test = [...assignment.values()].filter(split => split === 'test').length;
    expect(Math.abs(test - 0.4 * families.length)).toBeLessThanOrEqual(1);
    // The same seed always gives the same split.
    expect(assignFamilies(families, seed)).toEqual(assignment);
    assignments.add(JSON.stringify([...assignment].sort()));
  }
  // Different seeds give different splits.
  expect(assignments.size).toBeGreaterThan(90);

  const result = splitLabels(ample());
  const total = result.families.dev + result.families.test;
  expect(total).toBe(families.length);
  expect(Math.abs(result.families.test - 0.4 * total)).toBeLessThanOrEqual(1);
});

test('meets the C17 dev and test minima', () => {
  // Tight enough that seed 42 and some later seeds fall short of a minimum.
  const labels = dataset({ songs: 49, perSong: { tanglish: 6, typo: 5, exact: 2 }, negatives: 200 });
  const result = splitLabels(labels);
  for (const [category, minimum] of Object.entries(C17_MINIMA)) {
    expect(count(result.dev, category)).toBeGreaterThanOrEqual(minimum.dev);
    expect(count(result.test, category)).toBeGreaterThanOrEqual(minimum.test);
  }
  // Seeds run in order from 42; the first seed that meets every minimum is used and recorded.
  expect(result.seed).toBeGreaterThan(42);
  expect(result.seed).toBeLessThanOrEqual(141);
  expect(evaluateSeed(labels, result.seed).shortfalls).toEqual([]);
  for (let seed = 42; seed < result.seed; seed++) {
    expect(evaluateSeed(labels, seed).shortfalls.length).toBeGreaterThan(0);
  }
  expect(result.rejected_seeds).toBe(result.seed - 42);
  expect(splitLabels(labels)).toEqual(result);

  // Only approved labels with a completed double review are split or counted (CR-10).
  const ineligible = [
    label('p1', 'tanglish', '6', { review: { state: 'proposed', votes: [] } }),
    label('p2', 'tanglish', '6', { review: { state: 'disputed', votes: [{ reviewer: 'r01', verdict: 'accept' }, { reviewer: 'r02', verdict: 'reject' }] } }),
    label('p3', 'tanglish', '6', { review: { state: 'approved', votes: [{ reviewer: 'r01', verdict: 'accept' }] } }),
    label('p4', 'typo', '6', { review: { state: 'rejected', votes: [{ reviewer: 'r01', verdict: 'reject' }, { reviewer: 'r02', verdict: 'reject' }] } }),
  ];
  const mixed = splitLabels([...labels, ...ineligible]);
  expect(mixed.excluded).toEqual(['p1', 'p2', 'p3', 'p4']);
  expect([...mixed.dev, ...mixed.test].map(l => l.id)).not.toContain('p1');
  expect(mixed.dev).toEqual(result.dev);
  expect(mixed.test).toEqual(result.test);

  // 240 eligible tanglish labels cannot meet 150 + 100, however many proposals exist.
  const short = dataset({ songs: 39, perSong: { tanglish: 6, typo: 6, exact: 3 }, negatives: 250 });
  const proposals = Array.from({ length: 300 }, (_, i) =>
    label(`x${i}`, 'tanglish', 'S001', { review: { state: 'proposed', votes: [] } }));
  let error: unknown;
  try {
    splitLabels([...short, ...proposals]);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(SplitError);
  const { message, shortfalls } = error as SplitError;
  expect(message).toMatch(/42.*141/);
  expect(message).toMatch(/tanglish/);
  expect(shortfalls.some(s => s.category === 'tanglish')).toBe(true);
  for (const s of shortfalls) expect(s.have).toBeLessThan(s.need);
});

test('reports annotator overlap count', () => {
  // r10 annotates only family 6, so is always dev-only; r03 annotates every other family.
  const labels = dataset({
    songs: 60,
    perSong: { tanglish: 6, typo: 5, exact: 2 },
    negatives: 260,
    annotator: family => (family === '6' ? 'r10' : family.startsWith('neg-') ? 'r04' : 'r03'),
  });
  const result = splitLabels(labels);
  const dev = new Set(result.dev.map(l => l.annotator));
  const both = [...new Set(result.test.map(l => l.annotator))].filter(a => dev.has(a)).sort();
  expect(result.annotator_overlap).toEqual({ count: both.length, annotators: both });
  expect(result.annotator_overlap.annotators).toContain('r03');
  expect(result.annotator_overlap.annotators).not.toContain('r10');

  // One annotator per split: no overlap.
  const separate = splitLabels(labels.map(l => ({ ...l, annotator: result.test.some(t => t.id === l.id) ? 'r08' : 'r09' })));
  expect(separate.annotator_overlap).toEqual({ count: 0, annotators: [] });
});

test('labels:split writes dev.jsonl, test.jsonl, test.sha256 and the chosen seed', async () => {
  const labels = ample();
  const edition = await writeEdition(join(dir, 'edition'), songNumbers(60));
  const input = join(dir, 'working.jsonl');
  await writeFile(input, jsonl([...labels, label('p1', 'exact', '6', { review: { state: 'proposed', votes: [] } })]));
  const out = join(dir, 'labels');
  const summary = await splitFile(input, { edition, outDir: out });

  const dev = (await readFile(join(out, 'dev.jsonl'), 'utf8')).trimEnd().split('\n').map(row => JSON.parse(row));
  const heldOut = await readFile(join(out, 'test.jsonl'));
  const test = heldOut.toString('utf8').trimEnd().split('\n').map(row => JSON.parse(row));
  expect(dev.length + test.length).toBe(labels.length);
  expect(dev.every(l => l.split === 'dev')).toBe(true);
  expect(test.every(l => l.split === 'test')).toBe(true);
  // Canonical serialization: sorted keys, one label per line.
  expect(Object.keys(dev[0])).toEqual([...Object.keys(dev[0])].sort());

  const digest = createHash('sha256').update(heldOut).digest('hex');
  expect(await readFile(join(out, 'test.sha256'), 'utf8')).toBe(`${digest}  test.jsonl\n`);
  const record = JSON.parse(await readFile(join(out, 'split.json'), 'utf8'));
  expect(record).toEqual(summary);
  expect(record.seed).toBe(splitLabels(labels).seed);
  expect(record.excluded).toEqual(['p1']);
  expect(record.annotator_overlap.count).toBe(record.annotator_overlap.annotators.length);

  // A frozen split is never overwritten.
  await expect(splitFile(input, { edition, outDir: out })).rejects.toThrow(/already exists/);
  // Labels are checked against the edition.
  await rm(out, { recursive: true });
  const other = await writeEdition(join(dir, 'small'), songNumbers(5));
  await expect(splitFile(input, { edition: other, outDir: out })).rejects.toThrow(/song_number/);
});

test('the freeze-producing split always starts the seed search at 42', async () => {
  const labels = ample();
  const edition = await writeEdition(join(dir, 'edition'), songNumbers(60));
  const input = join(dir, 'working.jsonl');
  await writeFile(input, jsonl(labels));
  const out = join(dir, 'labels');
  // Q.4: seeds are tried from 42 up to 141; a caller cannot move the window.
  for (const seed of [0, 41, 43, 51, 142]) {
    await expect(splitFile(input, { edition, seed, outDir: out })).rejects.toThrow(/seed/);
  }
  const summary = await splitFile(input, { edition, seed: 42, outDir: out });
  expect(summary.first_seed).toBe(42);
  expect(summary.last_seed).toBe(141);
});
