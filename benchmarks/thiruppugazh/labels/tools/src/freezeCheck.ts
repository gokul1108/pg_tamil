import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { labelsPath } from '@pg-tamil/harness/src/labels.ts';

// Test-split freeze check (phases.md Q.4, CI step `labels-frozen`).
//
// 1. Once Q.6 has frozen the split, test.jsonl must hash to the value in
//    test.sha256. Before that, both files are absent and the check is skipped.
// 2. No tracked source file outside the allowlist may name test.jsonl. The
//    scan covers the extensions and roots below and skips test code, *.md,
//    docs/ and specs/; the runtime `loadLabels` guard protects every real read.

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));

export const LABELS_DIR = 'benchmarks/thiruppugazh/labels';
export const ALLOWLIST = 'benchmarks/thiruppugazh/labels/tools/test-access-allowlist.txt';
export const SCAN_ROOTS = ['crates', 'bindings', 'examples', 'benchmarks', 'sql', 'scripts'] as const;
export const SCAN_EXTENSIONS = ['.ts', '.tsx', '.js', '.rs', '.sql', '.sh', '.py'] as const;

const HELD_OUT = basename(labelsPath('test'));
const HASH_FILE = 'test.sha256';
/** The held-out file name, case-insensitively, not as the tail of a longer name such as latest.jsonl. */
const REFERENCE = new RegExp(`(?<![\\w.-])${HELD_OUT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');

/** Whether a repository-relative path is in the reference scan (tracking aside). */
export function inScanScope(path: string): boolean {
  const parts = path.split('/');
  const name = parts.at(-1)!;
  if (!(SCAN_ROOTS as readonly string[]).includes(parts[0]!)) return false;
  if (parts[0] === 'docs' || parts[0] === 'specs' || name.endsWith('.md')) return false;
  if (!SCAN_EXTENSIONS.some(extension => name.endsWith(extension))) return false;
  // Test code: **/test/**, **/tests/**, *.test.ts and *.spec.ts.
  if (parts.slice(0, -1).some(part => part === 'test' || part === 'tests')) return false;
  return !name.endsWith('.test.ts') && !name.endsWith('.spec.ts');
}

/** Repository-relative paths, one per line; blank lines and `#` comments are ignored. */
export function parseAllowlist(text: string): Set<string> {
  return new Set(text.split('\n').map(line => line.replace(/#.*/, '').trim()).filter(Boolean));
}

export type FreezeResult = { ok: boolean; problems: string[]; notes: string[]; scanned: number };

async function readOptional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR') return null;
    throw error;
  }
}

/** The hash in test.sha256, or null before Q.6 has frozen the split. Never opens the held-out file. */
export async function recordedHash(dir: string): Promise<string | null> {
  const recorded = await readOptional(join(dir, HASH_FILE));
  if (recorded === null) return null;
  const lines = recorded.toString('utf8').split('\n').filter(line => line.trim() !== '');
  const match = lines.length === 1 ? /^([0-9a-f]{64}) [ *](\S+)\s*$/.exec(lines[0]!) : null;
  if (!match || match[2] !== HELD_OUT) {
    throw new Error(`${LABELS_DIR}/${HASH_FILE} is malformed; expected one line "<sha256>  ${HELD_OUT}"`);
  }
  return match[1]!;
}

async function checkHash(root: string, problems: string[], notes: string[]): Promise<void> {
  const dir = join(root, LABELS_DIR);
  const heldOut = await readOptional(labelsPath('test', dir));
  let recorded: string | null;
  try {
    recorded = await recordedHash(dir);
  } catch (error) {
    return void problems.push((error as Error).message);
  }
  if (heldOut === null && recorded === null) {
    notes.push(`test split not frozen yet: neither ${LABELS_DIR}/${HELD_OUT} nor ${LABELS_DIR}/${HASH_FILE} exists; hash check skipped`);
    return;
  }
  if (heldOut === null) return void problems.push(`${LABELS_DIR}/${HASH_FILE} exists but ${LABELS_DIR}/${HELD_OUT} is missing`);
  if (recorded === null) return void problems.push(`${LABELS_DIR}/${HELD_OUT} exists but ${LABELS_DIR}/${HASH_FILE} is missing`);

  const actual = createHash('sha256').update(heldOut).digest('hex');
  if (actual !== recorded) {
    problems.push(`${LABELS_DIR}/${HELD_OUT} hash ${actual} differs from the frozen hash ${recorded} in ${HASH_FILE}`);
  } else {
    notes.push(`${LABELS_DIR}/${HELD_OUT} matches ${HASH_FILE} (${actual})`);
  }
}

async function trackedFiles(root: string): Promise<string[]> {
  const { stdout } = await promisify(execFile)('git', ['-C', root, 'ls-files', '-z'], { maxBuffer: 64 * 1024 * 1024 });
  return stdout.split('\0').filter(Boolean);
}

/** Runs both checks against the git repository at `root` (this repository by default). */
export async function freezeCheck({ root = REPO_ROOT }: { root?: string } = {}): Promise<FreezeResult> {
  const problems: string[] = [];
  const notes: string[] = [];
  await checkHash(root, problems, notes);

  const allowText = await readOptional(join(root, ALLOWLIST));
  if (allowText === null) problems.push(`${ALLOWLIST} is missing`);
  const allowed = parseAllowlist(allowText?.toString('utf8') ?? '');

  let scanned = 0;
  for (const path of await trackedFiles(root)) {
    if (!inScanScope(path) || allowed.has(path)) continue;
    const bytes = await readOptional(join(root, path));
    if (bytes === null) continue;
    scanned++;
    bytes.toString('utf8').split('\n').forEach((line, index) => {
      if (REFERENCE.test(line)) problems.push(`${path}:${index + 1}: names ${HELD_OUT} but is not in ${ALLOWLIST}`);
    });
  }
  return { ok: problems.length === 0, problems, notes, scanned };
}

if (import.meta.main) {
  try {
    const result = await freezeCheck();
    for (const note of result.notes) console.log(note);
    for (const problem of result.problems) console.error(problem);
    const summary = `scanned ${result.scanned} tracked source files`;
    if (result.ok) console.log(`labels-frozen: OK (${summary})`);
    else {
      console.error(`labels-frozen: FAILED with ${result.problems.length} problem(s) (${summary})`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
