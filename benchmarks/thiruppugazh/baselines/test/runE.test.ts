import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { parseManifest } from '@pg-tamil/importer/source';
import { compareNative, renderNative } from '../src/runE.ts';

const fixture = (path: string) => fileURLToPath(new URL(`../../../../fixtures/${path}`, import.meta.url));
const server = process.env.PG_TAMIL_PGRX_URL;

async function queries(): Promise<string[]> {
  const rows = await Promise.all(['search/plan-table.jsonl', 'queries/v1.jsonl'].map(async file =>
    (await readFile(fixture(file), 'utf8')).trim().split('\n').map(l => JSON.parse(l).query as string)));
  return [...new Set(rows.flat())];
}

// The `pgrx` CI job sets the URL. Locally: scripts in docs/gates/G6.md.
describe.skipIf(!server)('run E', () => {
  test('gives the same response as run D on every fixture query, errors included', async () => {
    const manifest = await parseManifest(fixture('editions/sample'));
    const all = await queries();
    const r = await compareNative(manifest, all, { server: server!, rounds: 1 });
    expect(r.queries).toBe(all.length);
    expect(r.differences).toEqual([]);
    // The fixtures include answers, abstentions and invalid queries.
    expect(r.outcomes.ok).toBeGreaterThan(5);
    expect(r.outcomes.no_confident_match).toBeGreaterThan(0);
    expect(r.outcomes.EmptyQuery).toBeGreaterThan(0);
    for (const s of [r.d, r.e]) {
      expect(s.ms).toHaveLength(all.length);
      expect(s.received).toBeGreaterThan(0);
    }
    // E also carries plans and candidates over the connection.
    expect(r.e.sent).toBeGreaterThan(r.d.sent);
    const md = renderNative(r);
    expect(md).toContain(`Identical responses: ${all.length} of ${all.length}`);
    expect(md).not.toContain('postgres://');
  });
});

test('a difference is reported, not hidden', () => {
  const run = { ms: [1, 2], sent: 10, received: 20 };
  const md = renderNative({
    queries: 2, rounds: 1, postgres: '17.0', extension: '1.0.0', outcomes: { ok: 2 }, d: run, e: run,
    differences: [{ query: 'x', d: 'a', e: 'b' }],
  });
  expect(md).toContain('Identical responses: 1 of 2');
  expect(md).toContain('"query": "x"');
});
