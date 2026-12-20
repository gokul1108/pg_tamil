// Generate G3 evidence from pre-split reader submissions. No ranking, alias
// fallback or evaluation split participates in the Branch C retrieval check.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { migrate, testDatabase, withClient } from '@pg-tamil/sql/db';
import { fromCsv } from '@pg-tamil/label-tools/from-csv';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';
import { importEditionWithKeys } from '@pg-tamil/importer/with-keys';
import { BUNDLE_SHA256, planQuery, RULES_VERSION } from '@pg-tamil/wasm';
import { loadTermStats } from '@pg-tamil/lib/db/stats';
import { fetchCandidates } from '@pg-tamil/lib/search/candidates';

type Line = { song_number: string; line_no: number };
type Hit = Line & { branch: string; skeleton_distance_bp: number | null };
const isOpening = (line: Line) => line.song_number === '6' && line.line_no === 1;

export function checkSpellings(rows: { annotator: string; category: string; accept: Line[] }[]) {
  if (rows.length < 10) throw new Error('Need at least 10 opening-line spellings.');
  const readers = new Set<string>();
  for (const row of rows) {
    if (row.category !== 'tanglish' || row.accept.length !== 1 || !isOpening(row.accept[0]!)) {
      throw new Error('Use only Tanglish submissions for song and line 6/1.');
    }
    if (!row.annotator.trim()) throw new Error('Missing reader ID.');
    readers.add(row.annotator.trim());
  }
  if (readers.size < 5) throw new Error('Need at least 5 independent readers.');
  return readers.size;
}

export function openingLine(hits: Hit[]) {
  const branch = hits.filter(hit => hit.branch === 'c');
  const i = branch.findIndex(isOpening);
  const distance = branch[i]?.skeleton_distance_bp ?? null;
  return {
    rank: i < 0 ? null : i + 1, skeleton_distance_bp: distance,
    passed: distance !== null && distance <= 3500,
  };
}

export async function measure(edition: string | EditionManifest, queries: string[]) {
  const db = await testDatabase();
  const writer = new pg.Pool({ connectionString: db.url, options: '-c role=tamil_writer' });
  const reader = new pg.Pool({ connectionString: db.url, options: '-c role=tamil_reader -c statement_timeout=2000' });
  for (const pool of [writer, reader]) {
    pool.on('error', () => console.warn('Idle pilot database connection lost.'));
  }
  try {
    await withClient(db.url, migrate);
    const { editionId, songs } = await importEditionWithKeys(writer, edition);
    const stats = await loadTermStats(reader, RULES_VERSION, editionId);
    const rows = [];
    for (const query of queries) {
      const result = planQuery(query, RULES_VERSION, stats);
      if (!result.ok) {
        rows.push({ query, literal_skeleton: null, ...openingLine([]), error: result.error.code });
        continue;
      }
      const plan = result.value;
      const hits = await fetchCandidates(reader, plan, RULES_VERSION, editionId, { openingPrefixes: false });
      const literal = plan.skeleton_variants.find(v => v.kind === 'literal');
      const raw = openingLine(hits);
      const production = openingLine(await fetchCandidates(reader, plan, RULES_VERSION, editionId));
      rows.push({ query, literal_skeleton: literal?.text ?? null, ...raw,
        production_rank: production.rank, production_distance_bp: production.skeleton_distance_bp,
        passed: raw.passed && production.passed });
    }
    return { songs, rows };
  } finally {
    try {
      await Promise.all([writer.end(), reader.end()]);
    } finally {
      await db.drop();
    }
  }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { edition: { type: 'string' } } });
  if (positionals.length !== 1 || !values.edition) throw new Error('Usage: pnpm gate:g3 <csv> --edition <dir>');
  const pilot = await parseManifest(values.edition);
  if (pilot.songs.length < 20) throw new Error('G3 requires the licensed 20-song pilot.');
  const labels = await fromCsv(positionals[0]!, pilot);
  const readers = checkSpellings(labels);
  const { songs, rows } = await measure(pilot, labels.map(l => l.query)).catch(() => {
    throw new Error('G3 measurement failed. Check local PostgreSQL, pilot import and query inputs.');
  });
  if (songs !== pilot.songs.length) throw new Error('Pilot size changed during measurement.');
  console.log(JSON.stringify({
    edition: labels[0]!.edition_code, revision: labels[0]!.edition_revision,
    rules_version: RULES_VERSION, bundle_sha256: BUNDLE_SHA256, readers, songs,
  }));
  console.table(rows);
  if (!rows.every(row => row.passed)) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error((error as Error).message);
    process.exitCode = 2;
  });
}
