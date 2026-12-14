// T2.2: native/WASM byte parity (C17 "Parity output", C18 boundary conversion).
//
// `parity-gen` (Rust) writes `target/parity/native`; this test writes
// `target/parity/wasm` from the same fixtures and compares the two trees
// byte for byte. Each output file holds one canonical JSON result per input
// case, in input order: the C12 envelope `{"ok":…,"value"|"error":…}` with
// UTF-16 spans (boundary JSON).
//
// Run it through `bindings/wasm/scripts/parity.sh`, which runs `parity-gen`
// first. The unit-test script (`pnpm test`) excludes this file.
//
// Adding a fixture directory (T3.7 `keys`/`queries`, T4.3 `ranking`): add a
// handler to HANDLERS here and the matching handler in
// `crates/parity-gen/src/main.rs`. Both sides walk the fixtures root, process
// every subdirectory they have a handler for and skip the rest.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

import { letters, normalize, tokenize } from '../ts/index.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURES = join(ROOT, 'fixtures');
const NATIVE = join(ROOT, 'target', 'parity', 'native');
const WASM = join(ROOT, 'target', 'parity', 'wasm');

/** Rules version used for every parity case (C1). */
const V1 = 1;

type Case = Record<string, unknown>;
/** One fixture file: its name in the fixture directory, and the adapter call for one case. */
type FileHandler = { file: string; run: (c: Case) => unknown };

/**
 * Fixture subdirectory → the files it holds and how to run each case.
 * Must list the same directories and files as `HANDLERS` in parity-gen.
 */
const HANDLERS: Record<string, FileHandler[]> = {
  unicode: [
    { file: 'normalize.jsonl', run: (c) => normalize(input(c), V1) },
    // C3: `letters` takes already-normalized text; the fixture input is normalized.
    { file: 'letters.jsonl', run: (c) => letters(input(c)) },
    { file: 'tokens.jsonl', run: (c) => tokenize(input(c), V1) },
  ],
};

function input(c: Case): string {
  const v = c['input'];
  if (typeof v !== 'string') throw new Error(`case ${String(c['id'])} has no string input`);
  return v;
}

/** Compares strings by Unicode code point (not UTF-16 unit), as the canonical form requires. */
function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a, (s) => s.codePointAt(0) ?? 0);
  const y = Array.from(b, (s) => s.codePointAt(0) ?? 0);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return x.length - y.length;
}

/**
 * Canonical JSON (contracts, General conventions): keys sorted by code point,
 * no insignificant whitespace, integers only. Strings use JSON.stringify
 * escaping, which matches serde_json for every valid Unicode string.
 */
function canonical(v: unknown): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'boolean':
      return v ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(v)) throw new Error(`canonical JSON allows only safe integers, got ${v}`);
      return String(v);
    case 'string':
      return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).sort(compareCodePoints);
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`canonical JSON cannot encode ${typeof v}`);
  }
}

/** Non-empty lines of a JSONL file, split on LF exactly as parity-gen does. */
function jsonlLines(text: string): string[] {
  return text.split('\n').filter((l) => l !== '');
}

/** Writes `target/parity/wasm`; returns the fixture subdirectories it skipped. */
function writeWasmOutput(): string[] {
  rmSync(WASM, { recursive: true, force: true });
  const skipped: string[] = [];
  const dirs = readdirSync(FIXTURES)
    .filter((d) => statSync(join(FIXTURES, d)).isDirectory())
    .sort(compareCodePoints);
  for (const name of Object.keys(HANDLERS)) {
    if (!dirs.includes(name)) throw new Error(`fixture directory ${name} is missing from ${FIXTURES}`);
  }
  for (const dir of dirs) {
    const files = HANDLERS[dir];
    if (files === undefined) {
      skipped.push(dir);
      continue;
    }
    mkdirSync(join(WASM, dir), { recursive: true });
    for (const { file, run } of files) {
      const cases = jsonlLines(readFileSync(join(FIXTURES, dir, file), 'utf8'));
      const out = cases.map((line) => canonical(run(JSON.parse(line) as Case)) + '\n').join('');
      writeFileSync(join(WASM, dir, file), out);
    }
  }
  return skipped;
}

/** Every file under `root`, as `/`-separated paths relative to it, sorted. */
function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(relative(root, p).split(sep).join('/'));
    }
  };
  walk(root);
  return out.sort(compareCodePoints);
}

/** Top-level directories of a parity tree. */
function topDirs(files: string[]): Set<string> {
  return new Set(files.map((f) => dirname(f).split('/')[0] ?? f));
}

/** Describes the first line where two output files differ, or null when they are identical. */
function firstDifference(rel: string, native: Buffer, wasm: Buffer): string | null {
  if (native.equals(wasm)) return null;
  const a = native.toString('utf8').split('\n');
  const b = wasm.toString('utf8').split('\n');
  let i = 0;
  while (i < Math.max(a.length, b.length) && a[i] === b[i]) i++;
  const fixture = join(FIXTURES, rel);
  const caseLine = existsSync(fixture) ? jsonlLines(readFileSync(fixture, 'utf8'))[i] : undefined;
  const id = caseLine === undefined ? '?' : String((JSON.parse(caseLine) as Case)['id']);
  return [
    `${rel}: first difference at line ${i + 1} (case ${id})`,
    `  native: ${a[i] ?? '<missing line>'}`,
    `  wasm:   ${b[i] ?? '<missing line>'}`,
  ].join('\n');
}

describe('canonical JSON', () => {
  test('sorts keys by code point and has no whitespace', () => {
    expect(canonical({ unit: 'utf16', end: 2, start: 0 })).toBe('{"end":2,"start":0,"unit":"utf16"}');
    // U+FF61 sorts before U+1F600 by code point, after it by UTF-16 unit.
    expect(canonical({ '\u{1F600}': 1, '｡': 2 })).toBe('{"｡":2,"\u{1F600}":1}');
    expect(canonical([true, null, 'a\tb'])).toBe('[true,null,"a\\tb"]');
  });

  test('rejects floats', () => {
    expect(() => canonical({ score: 0.5 })).toThrow();
  });
});

describe('native/WASM parity', () => {
  test('both adapters emit byte-identical canonical JSONL', () => {
    expect(existsSync(NATIVE), `${NATIVE} is missing: run cargo run -p parity-gen -- fixtures target/parity/native`).toBe(true);
    const skipped = writeWasmOutput();
    for (const d of skipped) console.log(`parity: skipped fixtures/${d} (no handler)`);

    const native = listFiles(NATIVE);
    const wasm = listFiles(WASM);
    const nativeDirs = topDirs(native);
    const wasmDirs = topDirs(wasm);
    const onlyNative = [...nativeDirs].filter((d) => !wasmDirs.has(d));
    const onlyWasm = [...wasmDirs].filter((d) => !nativeDirs.has(d));
    expect(onlyNative, 'directories only the native adapter produced').toEqual([]);
    expect(onlyWasm, 'directories only the WASM adapter produced').toEqual([]);
    expect(native, 'files produced by each adapter').toEqual(wasm);
    expect(native.length, 'parity output files').toBeGreaterThan(0);

    for (const rel of native) {
      const diff = firstDifference(rel, readFileSync(join(NATIVE, rel)), readFileSync(join(WASM, rel)));
      expect(diff, diff ?? '').toBeNull();
    }
    console.log(`parity: ${native.length} files identical`);
  });
});
