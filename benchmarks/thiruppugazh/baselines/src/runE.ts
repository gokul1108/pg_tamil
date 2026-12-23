import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { Socket } from 'node:net';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import pg from 'pg';
import { DASH, table } from '@pg-tamil/harness/src/report.ts';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';
import { RULES_VERSION, type ByteSpan, type Ranking } from '@pg-tamil/lib/core';
import type { Pool } from '@pg-tamil/lib/db/client';
import { analysisValue } from '@pg-tamil/lib/db/write';
import { searchEdition, type SearchEngine } from '@pg-tamil/lib/search/search';
import { scoredLabels } from './compare.ts';
import { sha256, withEdition } from './edition.ts';

type NativeLine = Omit<Ranking['results'][number], 'spans'> & { spans: ByteSpan[] };
type NativeRanking = Omit<Ranking, 'results' | 'suggestions'> & { results: NativeLine[]; suggestions: NativeLine[] };

/** The C12 codes. */
const ERROR_CODES = new Set(['EmptyQuery', 'QueryTooLong', 'InputTooLarge', 'UnknownRulesVersion', 'StatsInvalid', 'InvalidInput']);

/** A native byte span of `text` as a UTF-16 span. */
export function utf16Span(text: string, { start, end, unit }: ByteSpan): Ranking['results'][number]['spans'][number] {
  const bytes = Buffer.from(text);
  // A continuation byte is 0b10xxxxxx. Past the end there is no byte.
  const isBoundary = (n: number) => Number.isInteger(n) && n >= 0 && n <= bytes.length && (bytes[n]! & 0xc0) !== 0x80;
  if (unit !== 'byte' || start > end || !isBoundary(start) || !isBoundary(end)) {
    throw new Error(`Bad span ${start}-${end} ${unit}`);
  }
  const utf16 = (n: number) => bytes.toString('utf8', 0, n).length;
  return { start: utf16(start), end: utf16(end), unit: 'utf16' };
}

/** One `jsonb` result. A C12 error comes back from DETAIL in the form the WASM adapter gives it. */
async function call<T>(pool: Pick<Pool, 'query'>, sql: string, values: unknown[]): Promise<T> {
  try {
    return (await pool.query<{ value: T }>(sql, values)).rows[0]!.value;
  } catch (err) {
    const { code, detail } = err as { code?: string; detail?: string };
    if (code !== '22023' || !detail) throw err;
    return analysisValue<T>({ ok: false, error: JSON.parse(detail) });
  }
}

/**
 * The core as the extension's SQL functions. The shared search service still
 * fetches the candidates with the C15 SQL, so only planning and ranking move
 * into PostgreSQL.
 */
export function sqlEngine(pool: Pick<Pool, 'query'>): SearchEngine {
  return {
    draft: query => call(pool, 'SELECT tamil_plan_query($1, $2, $3::jsonb) AS value',
      [query, RULES_VERSION, JSON.stringify({ song_count: 0, terms: [] })]),
    async rank(query, stats, candidates) {
      const ranking = await call<NativeRanking>(pool,
        'SELECT tamil_rank(tamil_plan_query($1, $2, $3::jsonb), $4::jsonb) AS value',
        [query, RULES_VERSION, JSON.stringify(stats), JSON.stringify(candidates)]);
      const texts = new Map(candidates.map(c => [`${c.line_id}/${c.source_revision}`, c.original_text]));
      const boundary = (line: NativeLine): Ranking['results'][number] => {
        const text = texts.get(`${line.line_id}/${line.source_revision}`);
        if (text === undefined) throw new Error('Missing ranked source');
        return { ...line, spans: line.spans.map(span => utf16Span(text, span)) };
      };
      return { ...ranking, results: ranking.results.map(boundary), suggestions: ranking.suggestions.map(boundary) };
    },
  };
}

/** Latency of every timed query, and bytes on the wire over all of them. */
export interface Side { ms: number[]; sent: number; received: number }
export interface NativeComparison {
  queries: number;
  rounds: number;
  postgres: string;
  extension: string;
  /** Status or error code of run D, counted over the queries. */
  outcomes: Record<string, number>;
  d: Side;
  e: Side;
  differences: { query: string; d: unknown; e: unknown }[];
}

/** Connections of the application's reader role, with their sockets for byte counts. */
function meteredPool(url: string) {
  const pool = new pg.Pool({ connectionString: url, options: '-c role=tamil_reader' });
  const sockets: Socket[] = [];
  pool.on('error', () => console.warn('Idle benchmark database connection lost.'));
  pool.on('connect', client => {
    sockets.push((client as unknown as { connection: { stream: Socket } }).connection.stream);
  });
  const total = (key: 'bytesRead' | 'bytesWritten') => sockets.reduce((sum, s) => sum + s[key], 0);
  return { pool, bytes: () => ({ sent: total('bytesWritten'), received: total('bytesRead') }) };
}

/**
 * Runs D and E on one database of `server`, which must offer the pg_tamil
 * extension. Every query runs once untimed and then `rounds` times, with D and E
 * taking turns to go first. Every full response is compared with D's first one.
 */
export async function compareNative(
  manifest: EditionManifest, queries: readonly string[],
  { server, rounds, engine = sqlEngine }: { server: string; rounds: number; engine?: typeof sqlEngine },
): Promise<NativeComparison> {
  if (!queries.length) throw new Error('No queries');
  return withEdition(manifest, ['D'], async ({ url, pool, id }) => {
    await pool.query('CREATE EXTENSION pg_tamil');
    const { rows: [versions] } = await pool.query<{ postgres: string; extension: string }>(
      `SELECT current_setting('server_version') AS postgres, extversion AS extension
       FROM pg_extension WHERE extname = 'pg_tamil'`);
    const [d, e] = [meteredPool(url), meteredPool(url)];
    try {
      const systems = [
        { ...d, engine: undefined, side: { ms: [], sent: 0, received: 0 } as Side },
        { ...e, engine: engine(e.pool), side: { ms: [], sent: 0, received: 0 } as Side },
      ];
      const answer = async (query: string, { pool, engine }: (typeof systems)[number]) => {
        try {
          return await searchEdition(query, { pool, id, edition: manifest.code, engine });
        } catch (err) {
          // Only C12 errors are an answer. Anything else is a fault in the run.
          const error = err as Error & { code: string };
          if (!ERROR_CODES.has(error.code)) throw err;
          return { error: { ...error, message: error.message } };
        }
      };
      const outcomes: Record<string, number> = {};
      const differences = new Map<string, NativeComparison['differences'][number]>();
      const compare = (query: string, d: unknown, e: unknown) => {
        if (!differences.has(query) && !isDeepStrictEqual(d, e)) differences.set(query, { query, d, e });
      };
      const expected: Awaited<ReturnType<typeof answer>>[] = [];
      for (const query of queries) {
        const first = await answer(query, systems[0]!);
        expected.push(first);
        compare(query, first, await answer(query, systems[1]!));
        const outcome = 'error' in first ? first.error.code : first.response.status;
        outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      }
      const before = systems.map(s => s.bytes());
      for (let round = 0; round < rounds; round++) {
        for (const [i, query] of queries.entries()) {
          for (const s of (round + i) % 2 ? systems.toReversed() : systems) {
            const start = performance.now();
            const got = await answer(query, s);
            s.side.ms.push(performance.now() - start);
            compare(query, expected[i], got);
          }
        }
      }
      systems.forEach((s, i) => {
        const now = s.bytes();
        s.side.sent = now.sent - before[i]!.sent;
        s.side.received = now.received - before[i]!.received;
      });
      return {
        queries: queries.length, rounds, ...versions!, outcomes,
        d: systems[0]!.side, e: systems[1]!.side, differences: [...differences.values()],
      };
    } finally {
      await Promise.all([d.pool.end(), e.pool.end()]);
    }
  }, server);
}

export function renderNative(r: NativeComparison): string {
  const row = (name: string, { ms, sent, received }: Side) => {
    const sorted = ms.toSorted((a, b) => a - b);
    const at = (p: number) => sorted.length ? sorted[Math.ceil(p * sorted.length) - 1]!.toFixed(1) : DASH;
    const kib = (bytes: number) => ms.length ? (bytes / ms.length / 1024).toFixed(1) : DASH;
    return [name, String(ms.length), at(0.5), at(0.95), kib(sent), kib(received)];
  };
  return [
    '# Run D and Run E',
    'D plans and ranks with WASM in the application. E does both with the SQL functions of the pg_tamil extension. '
      + 'Both fetch candidates with the same C15 SQL, on the same server and database.',
    `PostgreSQL ${r.postgres}, pg_tamil ${r.extension}. ${r.queries} queries, ${r.rounds} timed rounds.`,
    `Identical responses: ${r.queries - r.differences.length} of ${r.queries}. `
      + `Outcomes: ${Object.entries(r.outcomes).map(([k, n]) => `${k} ${n}`).join(', ')}.`,
    table(['Run', 'Timed queries', 'p50 ms', 'p95 ms', 'KiB sent per query', 'KiB received per query'],
      [row('D', r.d), row('E', r.e)]),
    ...(r.differences.length ? [
      '## Differences',
      JSON.stringify(r.differences, null, 2).split('\n').map(line => '    ' + line).join('\n'),
    ] : []),
  ].join('\n\n') + '\n';
}

/** The committed fixture queries, which need no label data. */
async function fixtureQueries(): Promise<string[]> {
  const files = ['search/plan-table.jsonl', 'queries/v1.jsonl'].map(name =>
    fileURLToPath(new URL(`../../../../fixtures/${name}`, import.meta.url)));
  const rows = await Promise.all(files.map(async file =>
    (await readFile(file, 'utf8')).trim().split('\n').map(line => (JSON.parse(line) as { query: string }).query)));
  return [...new Set(rows.flat())];
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: {
      edition: { type: 'string' }, split: { type: 'string' }, rounds: { type: 'string', default: '5' }, out: { type: 'string' },
    }});
    const server = process.env.PG_TAMIL_PGRX_URL;
    const rounds = Number(values.rounds);
    if (!server) throw new Error('PG_TAMIL_PGRX_URL must name a server with the pg_tamil extension');
    if (!values.edition || !values.out || !Number.isInteger(rounds) || rounds < 1) {
      throw new Error('Usage: pnpm bench:native --edition <dir> [--split dev] [--rounds 5] --out <new.md>');
    }
    const queries = values.split
      ? (await scoredLabels({ split: values.split }, {})).labels.map(label => label.query)
      : await fixtureQueries();
    const manifest = await parseManifest(values.edition);
    const result = await compareNative(manifest, queries, { server, rounds });
    await mkdir(dirname(values.out), { recursive: true });
    await writeFile(values.out, `${renderNative(result)}\nCorpus: songs_sha256 ${sha256(manifest.songs)}.\n`, { flag: 'wx' });
    if (result.differences.length) throw new Error(`${result.differences.length} responses differ, see ${values.out}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
