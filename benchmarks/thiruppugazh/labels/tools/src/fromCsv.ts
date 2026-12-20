import { readFile, realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { LabelSchema, labelsPath, type Label } from '@pg-tamil/harness/src/labels.ts';
import { parseManifest, type EditionManifest } from '@pg-tamil/importer/source';
import { parse } from 'csv-parse/sync';
import { validateLabels } from './validate.ts';

const header = ['query', 'intended_song_number', 'intended_line_no', 'category', 'annotator'];

export async function fromCsv(path: string, source: string | EditionManifest): Promise<Label[]> {
  // CSVs are pre-split reader submissions. Never open the reserved label file as CSV.
  const heldOut = basename(labelsPath('test')).toLowerCase();
  const resolved = await realpath(path).catch(() => path);
  if ([path, resolved].some(name => basename(name).toLowerCase() === heldOut)) {
    throw new Error('refusing to read held-out labels as CSV');
  }

  const [columns, ...rows] = parse(await readFile(resolved), { bom: true, skip_empty_lines: true });
  const names = columns?.map(column => column.trim());
  if (!isDeepStrictEqual(names, header) && !isDeepStrictEqual(names, [...header, 'id'])) {
    throw new Error(`expected CSV header ${header} with optional trailing ,id`);
  }
  const edition = typeof source === 'string' ? await parseManifest(source) : source;
  const labels = rows.map((row, index) => {
    const [query, song_number, lines, category, annotator, explicitId] = row;
    const id = explicitId || `q${String(index + 1).padStart(4, '0')}`;
    const negative = category === 'negative';
    const crossLine = category === 'cross_line';
    if (negative && (song_number || lines)) {
      throw new Error(`${id}: negative rows must leave both intended fields empty`);
    }
    if (!negative && (!lines || !/^[1-9]\d*(\|[1-9]\d*)*$/.test(lines))) {
      throw new Error(`${id}: expected positive intended_line_no values separated by |`);
    }
    const numbers = lines ? lines.split('|').map(Number) : [];
    const result = LabelSchema.safeParse({
      id, query, category, annotator,
      split: 'dev',
      song_family: negative ? `neg-${id}` : song_number,
      edition_code: edition.code,
      edition_revision: edition.revision,
      accept: crossLine ? [] : numbers.map(line_no => ({ song_number, line_no, spans: [] })),
      accept_song: crossLine ? { song_number, supporting_lines: numbers } : null,
      confusable: [],
      review: { state: 'proposed', votes: [] },
      alias_served: false,
    });
    if (!result.success) {
      const issue = result.error.issues[0]!;
      throw new Error(`CSV record ${index + 1}: ${issue.path.join('.')}: ${issue.message}`);
    }
    return result.data;
  });
  validateLabels(labels, edition);
  return labels;
}

export function canonicalJsonl(labels: readonly Label[]): string {
  function sorted(_key: string, value: unknown): unknown {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
  }
  return labels.map(label => JSON.stringify(label, sorted) + '\n').join('');
}

if (import.meta.main) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { edition: { type: 'string' } } });
    if (positionals.length !== 1 || !values.edition) {
      throw new Error('Usage: pnpm labels:from-csv <csv> --edition <dir>');
    }
    process.stdout.write(canonicalJsonl(await fromCsv(positionals[0]!, values.edition)));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
