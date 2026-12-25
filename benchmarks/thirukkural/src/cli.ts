import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { compareNative } from '@pg-tamil/baselines/src/runE.ts';
import { diagnose } from './diagnose.ts';
import { loadKural } from './kural.ts';
import { extensionServer, measure } from './measure.ts';
import { buildSets, loadSources } from './queries.ts';
import { rankOf, renderKural } from './report.ts';

const INTRO = `# Thirukkural benchmark

Runs A to D search the 1,330 kurals of Project Madurai's page for queries that a script built. See [how it works](../README.md).

- **A** is PostgreSQL substring search, **B** is PostgreSQL full-text search, and **C** is a plain letter-by-letter transliteration with trigram matching. All three search single lines and also the two lines of a kural joined together.
- **D** is pg_tamil in the application. **S**, if shown, is [the SQL example](../../../examples/sql/README.md), with pg_tamil as an extension and no application.

**These are not queries typed by readers.** The figures do not count towards gate G4.`;

/** pnpm bench:kural [--round <n>] --out <new.md> */
export async function benchKural(out: string, round = 1): Promise<void> {
  const manifest = await loadKural();
  const sources = await loadSources();
  const sets = buildSets(manifest, sources, { round });
  const labels = sets.flatMap(s => s.labels);
  const { runs, environment, extra } = await measure(manifest, labels, (d, run) => {
    const missed = run.outcomes.filter(o => /^roman-couplet-\d/.test(o.label.id) && rankOf(o) !== 1);
    return diagnose(d, missed, kural => sources.romanised[Number(kural) - 1]!.map(l => l.toLowerCase()));
  });
  const report = renderKural(sets, runs, { round, ...environment }, extra);
  const server = extensionServer();
  const extension = server
    ? await compareNative(manifest, labels.map(l => l.query), { server, rounds: 0 }).then(r =>
      `pg_tamil ${r.extension} on PostgreSQL ${r.postgres} gave the same response as the application for ${r.queries - r.differences.length} of ${r.queries} queries.`)
    : 'Not run. It needs `PG_TAMIL_PGRX_URL`.';
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${INTRO}\n\n${report}\n## The PostgreSQL extension\n\n${extension}\n`, { flag: 'wx' });
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { out: { type: 'string' }, round: { type: 'string', default: '1' } } });
    const round = Number(values.round);
    if (!values.out || !Number.isInteger(round) || round < 1) throw new Error('Usage: pnpm bench:kural [--round <n>] --out <new.md>');
    await benchKural(values.out, round);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
