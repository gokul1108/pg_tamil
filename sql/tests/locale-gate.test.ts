import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { localeGate } from '../../scripts/db.ts';
import { openTestDb, type MigratedDb } from './fixtures.ts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GATE_SCRIPT = fileURLToPath(new URL('../../scripts/locale-gate.ts', import.meta.url));

let db: MigratedDb;

beforeAll(async () => {
  db = await openTestDb();
});
afterAll(async () => {
  await db?.close();
});

test('locale gate ascii trigrams are locale independent', async () => {
  const c = db.client;
  const g = await localeGate(c);
  expect(g.ascii_trgm).toEqual(['  m', '  t', ' mu', ' ta', 'ait', 'aru', 'it ', 'mut', 'ru ', 'tai', 'tar', 'tta', 'utt']);
  expect(g.pass).toBe(true);
});

test('locale gate reports the database locale and the Tamil trigrams', async () => {
  const g = await localeGate(db.client);
  expect(Object.keys(g).sort()).toEqual(['ascii_trgm', 'datcollate', 'datctype', 'datlocprovider', 'pass', 'tamil_trgm']);
  expect(typeof g.datcollate).toBe('string');
  expect(typeof g.datctype).toBe('string');
  expect(['b', 'c', 'i']).toContain(g.datlocprovider);
  expect(Array.isArray(g.tamil_trgm)).toBe(true);
});

function runGate(env: NodeJS.ProcessEnv, args: string[] = []) {
  return spawnSync(process.execPath, [GATE_SCRIPT, ...args], { cwd: REPO_ROOT, env, encoding: 'utf8' });
}

function envWithout(...names: string[]): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const n of names) delete env[n];
  return env;
}

test('locale-gate CLI prints the JSON and exits 0 when the gate passes', () => {
  const r = runGate({ ...envWithout('DATABASE_URL'), DATABASE_URL: db.url });
  expect(r.status).toBe(0);
  const out = JSON.parse(r.stdout) as { pass: boolean; ascii_trgm: string[] };
  expect(out.pass).toBe(true);
  expect(out.ascii_trgm).toHaveLength(13);
  expect(r.stdout).not.toContain(db.url);
});

test('locale-gate CLI ignores argv and fails without DATABASE_URL', () => {
  const r = runGate(envWithout('DATABASE_URL'), [db.url]);
  expect(r.status).not.toBe(0);
  expect(r.stdout).toBe('');
  expect(r.stderr).toMatch(/DATABASE_URL/);
  expect(r.stderr).not.toContain(db.url);
});
