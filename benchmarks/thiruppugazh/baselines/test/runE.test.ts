import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { parseManifest } from '@pg-tamil/importer/source';
import { compareNative, renderNative, sqlEngine, utf16Span } from '../src/runE.ts';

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

  test('finds a difference that shows only in a timed round, and an error of one side only', async () => {
    const manifest = await parseManifest(fixture('editions/sample'));
    const calls = new Map<string, number>();
    const r = await compareNative(manifest, ['muthai tharu', 'murugan'], {
      server: server!, rounds: 2,
      engine: pool => {
        const real = sqlEngine(pool);
        return {
          draft: real.draft,
          async rank(query, stats, candidates) {
            const call = (calls.get(query) ?? 0) + 1;
            calls.set(query, call);
            if (query === 'murugan') return real.rank(query, stats, candidates.map(c => ({ ...c, line_id: 2 ** 53 })));
            const ranking = await real.rank(query, stats, candidates);
            return call === 1 ? ranking : { ...ranking, status: 'no_confident_match' };
          },
        };
      },
    });
    expect(r.differences.map(d => d.query).toSorted()).toEqual(['murugan', 'muthai tharu']);
    expect(r.differences.find(d => d.query === 'murugan')!.e).toMatchObject({ error: { code: 'InvalidInput' } });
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

test('no queries is an error, not a perfect result', async () => {
  const manifest = await parseManifest(fixture('editions/sample'));
  await expect(compareNative(manifest, [], { server: 'postgres://127.0.0.1:1/x', rounds: 1 })).rejects.toThrow('No queries');
});

test('byte spans become UTF-16 spans, and a bad one is an error', () => {
  const text = 'aத\u{1F600}b'; // Bytes 0, 1, 4 and 8.
  const span = (start: number, end: number, unit = 'byte') => ({ start, end, unit }) as Parameters<typeof utf16Span>[1];
  expect(utf16Span(text, span(1, 8))).toEqual({ start: 1, end: 4, unit: 'utf16' });
  expect(utf16Span(text, span(8, 9))).toEqual({ start: 4, end: 5, unit: 'utf16' });
  for (const bad of [span(1, 8, 'utf16'), span(2, 4), span(1, 5), span(4, 1), span(8, 10), span(-1, 1), span(0.5, 1)]) {
    expect(() => utf16Span(text, bad), JSON.stringify(bad)).toThrow('Bad span');
  }
});
