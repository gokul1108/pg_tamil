import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';

// Runs A–C must work in a checkout without the built WASM or generated SQL (T0.5).
// These factories fail as those modules do there, and only if something imports them.
const missing = vi.hoisted(() => () => { throw new Error('build artifacts are missing'); });
vi.mock('@pg-tamil/wasm', missing);
vi.mock('@pg-tamil/importer/with-keys', missing);
vi.mock('@pg-tamil/lib/search/search', missing);

test('the baseline report needs no core build artifacts', async () => {
  const { baselineReport } = await import('../src/cli.ts');
  const report = await baselineReport(fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url)), [{
    id: 'x', category: 'exact', query: 'பத்தித் திருநகை', split: 'dev', song_family: '6',
    edition_code: 'pilot-edition', edition_revision: '2026-12-01',
    accept: [{ song_number: '6', line_no: 1, spans: [] }], accept_song: null, confusable: [], annotator: 'fixture',
    review: { state: 'proposed', votes: [] }, alias_served: false,
  }]);
  expect(report).toContain('Systems: A, B, C');
});
