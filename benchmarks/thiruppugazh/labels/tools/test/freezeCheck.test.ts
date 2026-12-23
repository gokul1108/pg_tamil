import { execFileSync } from 'node:child_process';
import { appendFile, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { freezeCheck, frozenSplit } from '../src/freezeCheck.ts';
import { splitFile } from '../src/split.ts';
import { ample, jsonl, songNumbers, writeEdition } from './splitFixtures.ts';

// Each test builds a throwaway git repository shaped like this one.
const allowlist = fileURLToPath(new URL('../test-access-allowlist.txt', import.meta.url));
const ALLOWLIST = 'benchmarks/thiruppugazh/labels/tools/test-access-allowlist.txt';
const LABELS = 'benchmarks/thiruppugazh/labels';
const HELD_OUT = ['test', 'jsonl'].join('.');

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'label-freeze-'));
  vi.stubEnv('PG_TAMIL_FINAL_AUTH', undefined);
  execFileSync('git', ['init', '-q'], { cwd: root });
  await mkdir(join(root, dirname(ALLOWLIST)), { recursive: true });
  await copyFile(allowlist, join(root, ALLOWLIST));
  await track(ALLOWLIST);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

async function put(path: string, text: string) {
  await mkdir(join(root, dirname(path)), { recursive: true });
  await writeFile(join(root, path), text);
}
async function track(...paths: string[]) {
  execFileSync('git', ['add', '--', ...paths], { cwd: root });
}
async function tracked(path: string, text: string) {
  await put(path, text);
  await track(path);
}

test('freeze check fails when test.jsonl hash differs', async () => {
  // Before Q.6 there is nothing to freeze: the hash check is skipped.
  const before = await freezeCheck({ root });
  expect(before.problems).toEqual([]);
  expect(before.ok).toBe(true);
  expect(before.notes.join('\n')).toMatch(/not frozen/);

  const edition = await writeEdition(join(root, 'edition'), songNumbers(60));
  await put('working.jsonl', jsonl(ample()));
  await splitFile(join(root, 'working.jsonl'), { edition, outDir: join(root, LABELS) });
  await track(LABELS);
  expect(await freezeCheck({ root })).toMatchObject({ ok: true, problems: [] });

  await appendFile(join(root, LABELS, HELD_OUT), '\n');
  const changed = await freezeCheck({ root });
  expect(changed.ok).toBe(false);
  expect(changed.problems.join('\n')).toMatch(/hash/);

  // A missing hash file, or a hash without its file, also fails.
  await rm(join(root, LABELS, 'test.sha256'));
  expect((await freezeCheck({ root })).problems.join('\n')).toMatch(/test\.sha256/);
  await rm(join(root, LABELS, HELD_OUT));
  await put(`${LABELS}/test.sha256`, `${'0'.repeat(64)}  ${HELD_OUT}\n`);
  expect((await freezeCheck({ root })).ok).toBe(false);
  await put(`${LABELS}/test.sha256`, 'not a hash\n');
  await put(`${LABELS}/${HELD_OUT}`, '');
  expect((await freezeCheck({ root })).problems.join('\n')).toMatch(/malformed/);
});

test('freeze check fails when a non-allowlisted file references test.jsonl', async () => {
  await tracked('benchmarks/thiruppugazh/harness/src/labels.ts', `const name = '${HELD_OUT}';\n`);
  await tracked('benchmarks/thiruppugazh/labels/tools/src/split.ts', `// writes ${HELD_OUT}\n`);
  await tracked('benchmarks/thiruppugazh/labels/tools/src/freezeCheck.ts', `// hashes ${HELD_OUT}\n`);
  // Near misses that are not the held-out file, and files outside the scan scope.
  await tracked('benchmarks/thiruppugazh/harness/src/run.ts', 'const ok = ["latest.jsonl", "my-test.jsonl", "dev.jsonl"];\n');
  await tracked('benchmarks/thiruppugazh/data.json', `{ "file": "${HELD_OUT}" }\n`);
  await tracked('tools/other.ts', `const p = '${HELD_OUT}';\n`);
  await put('crates/core/src/untracked.rs', `const P: &str = "${HELD_OUT}";\n`);
  expect(await freezeCheck({ root })).toMatchObject({ ok: true, problems: [] });

  const offenders = [
    ['benchmarks/thiruppugazh/harness/src/report.ts', `\nconst path = 'labels/${HELD_OUT}';\n`, 2],
    ['crates/core/src/lib.rs', `const P: &str = "${HELD_OUT.toUpperCase()}";\n`, 1],
    ['bindings/wasm/index.js', `load("${HELD_OUT}")\n`, 1],
    ['examples/thiruppugazh/app/page.tsx', `// reads ${HELD_OUT}\n`, 1],
    ['sql/load.sql', `-- ${HELD_OUT}\n`, 1],
    ['scripts/peek.sh', `cat labels/${HELD_OUT}\n`, 1],
    ['scripts/peek.py', `open("${HELD_OUT}")\n`, 1],
  ] as const;
  for (const [path, text] of offenders) await tracked(path, text);
  const result = await freezeCheck({ root });
  expect(result.ok).toBe(false);
  expect(result.problems).toHaveLength(offenders.length);
  for (const [path, , line] of offenders) {
    expect(result.problems).toContainEqual(expect.stringContaining(`${path}:${line}`));
  }
});

test('freeze check ignores test code that names test.jsonl', async () => {
  const text = `await expect(loadLabels('${HELD_OUT}')).rejects.toThrow();\n`;
  const testCode = [
    'benchmarks/thiruppugazh/harness/test/labels.test.ts',
    'benchmarks/thiruppugazh/labels/tools/test/helpers.ts',
    'crates/core/tests/split.rs',
    'examples/thiruppugazh/app/src/page.test.ts',
    'bindings/wasm/src/search.spec.ts',
    'benchmarks/thiruppugazh/README.md',
    'docs/en/labels.md',
    'specs/phases.md',
  ];
  for (const path of testCode) await tracked(path, text);
  const result = await freezeCheck({ root });
  expect(result).toMatchObject({ ok: true, problems: [] });

  // The same line outside test code is still caught.
  await tracked('benchmarks/thiruppugazh/harness/src/runD.ts', text);
  expect((await freezeCheck({ root })).problems).toEqual([
    expect.stringContaining('benchmarks/thiruppugazh/harness/src/runD.ts:1'),
  ]);
});

test('frozenSplit returns the hash of a matching split and refuses anything else', async () => {
  const dir = join(root, LABELS);
  await expect(frozenSplit(dir)).resolves.toBeNull();
  const edition = await writeEdition(join(root, 'edition'), songNumbers(60));
  await put('working.jsonl', jsonl(ample()));
  const { test_sha256 } = await splitFile(join(root, 'working.jsonl'), { edition, outDir: dir });
  await expect(frozenSplit(dir)).resolves.toBe(test_sha256);
  await appendFile(join(dir, HELD_OUT), '\n');
  await expect(frozenSplit(dir)).rejects.toThrow(/differs from the frozen hash/);
  await rm(join(dir, 'test.sha256'));
  await expect(frozenSplit(dir)).rejects.toThrow(/test\.sha256 is missing/);
});
