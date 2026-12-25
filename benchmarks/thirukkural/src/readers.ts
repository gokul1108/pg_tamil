import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { table } from '@pg-tamil/harness/src/report.ts';
import type { RunResult } from '@pg-tamil/harness/src/run.ts';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { parse } from 'csv-parse/sync';
import { loadKural } from './kural.ts';
import { measure } from './measure.ts';
import { buildSets, loadSources, type QuerySet, type Sources } from './queries.ts';
import { rankOf, renderKural } from './report.ts';

const COLUMNS = ['reader', 'agreed_on', 'task', 'kural', 'note', 'query'];
const TASKS = [
  { name: 'memory', category: 'cross_line', title: 'A kural that the reader remembered' },
  { name: 'shown', category: 'cross_line', title: 'A kural that the reader had just read in Tamil' },
  { name: 'absent', category: 'negative', title: 'Another song or poem' },
] as const;

export type Answer = { reader: string; task: (typeof TASKS)[number]['name']; kural: string; query: string };

/** Reads one file that the form saved. `name` is for the error messages. */
export function readAnswers(name: string, csv: string): Answer[] {
  const [columns, ...rows] = parse(csv, { bom: true, skip_empty_lines: true }) as string[][];
  if (columns?.join() !== COLUMNS.join()) throw new Error(`${name}: expected the columns ${COLUMNS}`);
  return rows.map((row, i) => {
    const [reader, agreed_on, task, kural, note, query] = row.map(cell => cell.trim()) as [string, string, string, string, string, string];
    const refuse = (why: string) => new Error(`${name}, row ${i + 1}: ${why}`);
    if (!/^[a-z0-9]+$/.test(reader)) throw refuse('no reader code');
    if (!/^\d{4}-\d\d-\d\d$/.test(agreed_on)) throw refuse('no date of agreement');
    const known = TASKS.find(t => t.name === task);
    if (!known) throw refuse('unknown task');
    if (!query) throw refuse('empty query');
    if (known.name === 'absent') {
      if (kural) throw refuse('an absent text has no number');
    } else if (!/^[1-9]\d*$/.test(kural) || Number(kural) > 1330) {
      throw refuse(`write the number of the kural${note ? ` (note: ${note})` : ''}`);
    }
    return { reader, task: known.name, kural, query };
  });
}

export function readerSets(manifest: EditionManifest, answers: readonly Answer[]): QuerySet[] {
  return TASKS.map(({ name, category, title }) => ({
    name, category, title,
    labels: answers.filter(a => a.task === name).map(({ reader, kural, query }, i): Label => {
      const id = `${name}-${String(i + 1).padStart(3, '0')}`;
      return {
        id, query, category, split: 'dev', song_family: kural || `neg-${id}`,
        edition_code: manifest.code, edition_revision: manifest.revision, accept: [],
        accept_song: kural ? { song_number: kural, supporting_lines: [1, 2] } : null,
        confusable: [], annotator: reader, review: { state: 'proposed', votes: [] }, alias_served: false,
      };
    }),
  })).filter(set => set.labels.length);
}

/** One reader who types in an unusual way can move the total, so the report shows each one. */
export function byReader(d: RunResult): string {
  const readers = [...new Set(d.outcomes.map(o => o.label.annotator))].sort();
  return table(['Reader', 'Searches for a kural', 'Right kural first', 'Searches for an absent text', 'Wrong answers'], readers.map(reader => {
    const own = d.outcomes.filter(o => o.label.annotator === reader);
    const [absent, present] = [own.filter(o => !o.label.accept_song), own.filter(o => o.label.accept_song)];
    return [reader, present.length, present.filter(o => rankOf(o) === 1).length,
      absent.length, absent.filter(o => o.result.status === 'ok').length].map(String);
  }));
}

/** The form as one HTML file. It shows kurals that both sources spell alike, so damaged ones stay out. */
export async function readerForm(manifest: EditionManifest, sources: Sources): Promise<string> {
  const whole = buildSets(manifest, sources, { all: true }).find(s => s.name === 'roman-couplet')!;
  const verses = whole.labels.map(l => Number(l.song_family)).sort((a, b) => a - b)
    .map(number => [number, ...manifest.songs[number - 1]!.lines.map(l => l.text)]);
  const template = await readFile(new URL('../reader-form.html', import.meta.url), 'utf8');
  return template.replace('[/*verses*/]', () => JSON.stringify(verses));
}

const INTRO = `# Thirukkural searches typed by readers

Readers typed these searches in the [reader form](../README.md#ask-real-readers). Runs A to D and S are explained there too.

- For a kural, the right answer is its number, whichever part of it the reader typed. "Cross-line Hit@5" in the details asks for both lines, so it does not suit these searches.
- One reader gives several searches. They are not independent, so the real uncertainty is larger than the intervals say.
- Nobody has checked these searches twice, so they do not count towards gate G4.`;

/** pnpm study:form --out <form.html>, or pnpm study:score <folder of csv files> --out <new.md> */
export async function main(args: string[]): Promise<void> {
  const { positionals: [command, folder, ...rest], values: { out } } =
    parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' } } });
  if (!out || rest.length || (command === 'form' ? folder : command !== 'score' || !folder)) {
    throw new Error('Usage: pnpm study:form --out <form.html>, or pnpm study:score <folder> --out <new.md>');
  }
  const manifest = await loadKural();
  let text;
  if (command === 'form') text = await readerForm(manifest, await loadSources());
  else {
    const files = (await readdir(folder!)).filter(name => name.endsWith('.csv')).sort();
    const answers = (await Promise.all(files.map(async name => readAnswers(name, await readFile(join(folder!, name), 'utf8'))))).flat();
    if (!answers.length) throw new Error(`${folder}: no answers`);
    const sets = readerSets(manifest, answers);
    const { runs, environment } = await measure(manifest, sets.flatMap(s => s.labels));
    const d = runs.find(r => r.system === 'D')!;
    text = [INTRO, '## Each reader', 'With pg_tamil, run D.', byReader(d), renderKural(sets, runs, environment)].join('\n\n');
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, text, { flag: 'wx' });
}

if (import.meta.main) {
  try { await main(process.argv.slice(2)); } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
