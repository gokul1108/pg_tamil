import { createHash } from 'node:crypto';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { gitState } from '@pg-tamil/baselines/src/fullReport.ts';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { table } from '@pg-tamil/harness/src/report.ts';
import type { RunResult } from '@pg-tamil/harness/src/run.ts';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { planQuery, RULES_VERSION } from '@pg-tamil/wasm';
import { parse } from 'csv-parse/sync';
import { compact, loadKural, tamilWords } from './kural.ts';
import { measure } from './measure.ts';
import { buildSets, loadSources, type QuerySet, type Sources } from './queries.ts';
import { literal, rankOf, renderKural } from './report.ts';

const COLUMNS = ['reader', 'agreed_on', 'task', 'kural', 'note', 'query'];
/** What the form asks for, in this order. */
const TASKS = [
  { name: 'memory', count: 3, category: 'cross_line', title: 'A kural that the reader remembered' },
  { name: 'shown', count: 8, category: 'cross_line', title: 'A kural that the reader had just read in Tamil' },
  { name: 'absent', count: 3, category: 'negative', title: 'Another song or poem' },
] as const;

export type Answer = { reader: string; task: (typeof TASKS)[number]['name']; kural: string; query: string };

const isDate = (text: string) => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(`${text}T`);
};

/** Reads one file that the form saved. `name` is for the error messages. */
export function readAnswers(name: string, csv: string): Answer[] {
  const [columns, ...rows] = parse(csv, { bom: true, skip_empty_lines: true }) as string[][];
  if (columns?.join() !== COLUMNS.join()) throw new Error(`${name}: expected the columns ${COLUMNS}`);
  const answers = rows.map((row, i): Answer => {
    const [reader, agreed_on, task, kural, note, query] = row.map(cell => cell.trim()) as [string, string, string, string, string, string];
    const refuse = (why: string) => new Error(`${name}, row ${i + 1}: ${why}`);
    if (!/^[a-z][a-z0-9]+$/.test(reader)) throw refuse('no reader code');
    if (!isDate(agreed_on)) throw refuse('no date of agreement');
    const known = TASKS.find(t => t.name === task);
    if (!known) throw refuse('unknown task');
    if (/[\p{Cc}\u2028\u2029]/u.test(query)) throw refuse('line break or control character in the query');
    // The search refuses these too. Here the message names the row, before anything is scored.
    const plan = query ? planQuery(query, RULES_VERSION, { song_count: 0, terms: [] }) : undefined;
    if (!plan?.ok) throw refuse(plan ? plan.error.code : 'empty query');
    if (known.name === 'absent') {
      if (kural) throw refuse('an absent text has no number');
    } else if (!/^[1-9]\d*$/.test(kural) || Number(kural) > 1330) {
      throw refuse(`write the number of the kural${note ? ` (note: ${note})` : ''}`);
    }
    return { reader, task: known.name, kural, query };
  });
  if (new Set(answers.map(a => a.reader)).size > 1) throw new Error(`${name}: more than one reader`);
  for (const task of TASKS) {
    const { length } = answers.filter(a => a.task === task.name);
    if (length > task.count) throw new Error(`${name}: ${length} answers for "${task.name}", the form asks for ${task.count}`);
  }
  return answers;
}

const REMOVED = 'removed.txt';
const FROZEN = 'frozen.json';
const REPORT = 'report.md';
type Git = Awaited<ReturnType<typeof gitState>>;
type Frozen = { frozen_at: string; commit: string; files: Record<string, string> };
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

/** The files of the study with their contents, in the order of their names. */
async function studyFiles(folder: string): Promise<Map<string, string>> {
  const names = (await readdir(folder)).filter(name => name.endsWith('.csv') || name === REMOVED).sort();
  return new Map(await Promise.all(names.map(async name => [name, await readFile(join(folder, name), 'utf8')] as const)));
}

function readAll(files: Map<string, string>): Answer[] {
  const from = new Map<string, string>();
  const answers = [...files].filter(([name]) => name !== REMOVED).flatMap(([name, text]) => {
    const own = readAnswers(name, text);
    const reader = own[0]?.reader;
    if (reader && from.has(reader)) throw new Error(`${name}: reader ${reader} is also in ${from.get(reader)}`);
    if (reader) from.set(reader, name);
    return own;
  });
  if (!answers.length) throw new Error('no answers');
  return answers;
}

const clean = (git: Git) => {
  if (git.dirty) throw new Error('The checkout has uncommitted or untracked files, so the commit would not name the search.');
};

/** Records the answers and the version of the search. Gives the checksum of that record. */
export async function freeze(folder: string, git: Git): Promise<string> {
  clean(git);
  const files = await studyFiles(folder);
  if (!files.get(REMOVED)?.trim()) throw new Error(`Write in ${REMOVED} which rows you removed or changed, and why. Write "nothing" if there are none.`);
  readAll(files);
  const frozen: Frozen = { frozen_at: new Date().toISOString(), commit: git.sha,
    files: Object.fromEntries([...files].map(([name, text]) => [name, hash(text)])) };
  const text = JSON.stringify(frozen, null, 2) + '\n';
  await writeFile(join(folder, FROZEN), text, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
    throw e.code === 'EEXIST' ? new Error(`These answers are already frozen: ${join(folder, FROZEN)}`) : e;
  });
  return hash(text);
}

/** Stops unless the answers and the search are the frozen ones and have not been scored. */
export async function checkFrozen(folder: string, git: Git) {
  const text = await readFile(join(folder, FROZEN), 'utf8').catch(() => { throw new Error(`No ${FROZEN}. Run pnpm study:freeze first.`); });
  const frozen = JSON.parse(text) as Frozen;
  if (await access(join(folder, REPORT)).then(() => true, () => false)) throw new Error(`This study has been scored: ${join(folder, REPORT)}`);
  clean(git);
  if (git.sha !== frozen.commit) throw new Error(`The answers were frozen with commit ${frozen.commit}. Check it out first.`);
  const files = await studyFiles(folder);
  const now = Object.fromEntries([...files].map(([name, content]) => [name, hash(content)]));
  const changed = [...new Set([...Object.keys(frozen.files), ...files.keys()])].find(name => now[name] !== frozen.files[name]);
  if (changed) throw new Error(`${changed} has changed since the freeze.`);
  return { frozen, checksum: hash(text), answers: readAll(files), removed: files.get(REMOVED)!.trim() };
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

/**
 * The form as one HTML file. The verses come from `tamil.tsv`. Damaged ones stay out: both Tamil copies
 * must have the same letters, and the same words as the romanised lines. Kurals 434 and 651 have the
 * same misprint in both, a word that starts with a consonant without a vowel.
 */
export async function readerForm(manifest: EditionManifest, sources: Sources): Promise<string> {
  const letters = (lines: readonly string[]) => compact(tamilWords(lines.join(' ')));
  const whole = buildSets(manifest, sources, { all: true }).find(s => s.name === 'roman-couplet')!;
  const verses = whole.labels.map(l => Number(l.song_family)).sort((a, b) => a - b)
    .filter(number => letters(sources.tamil[number - 1]!) === letters(manifest.songs[number - 1]!.lines.map(l => l.text)))
    .map((number): [number, string, string] => [number, ...sources.tamil[number - 1]!])
    .filter(([, ...lines]) => !lines.some(line => /(^| )[\u0b95-\u0bb9]\u0bcd/.test(line)));
  const tasks = Object.fromEntries(TASKS.map(t => [t.name, t.count]));
  // Whoever gets the form gets the licence of the verses with it. It is the licence of this project too.
  const licence = (await readFile(new URL('../../../LICENSE', import.meta.url), 'utf8')).trim();
  const template = await readFile(new URL('../reader-form.html', import.meta.url), 'utf8');
  return template.replace('{/*study*/}', () => JSON.stringify({ tasks, verses, licence }).replaceAll('<', '\\u003c'));
}

const INTRO = `# Thirukkural searches typed by readers

Readers typed these searches in the [reader form](https://github.com/gokul1108/pg_tamil/blob/main/benchmarks/thirukkural/README.md#ask-real-readers), which also explains the runs A to D and S.

- For a kural, the right answer is its number, whichever part of it the reader typed. "Cross-line Hit@5" in the details asks for both lines, so it does not suit these searches.
- One reader gives several searches. They are not independent, so the real uncertainty is larger than the intervals say.
- Nobody has checked these searches twice, so they do not count towards gate G4.`;

/** Whether readers searched for parts of a kural, or typed all of its seven words. */
export function partial(answers: readonly Answer[]): string {
  const present = answers.filter(a => a.task !== 'absent');
  const short = present.filter(a => a.query.split(/\s+/).length <= 4).length;
  return `${short} of ${present.length} searches for a kural had four words or fewer. A whole kural has about seven.`;
}

const USAGE = 'Usage: pnpm study:form --out <form.html>, pnpm study:freeze <folder>, or pnpm study:score <folder>';

export async function main(args: string[]): Promise<void> {
  const { positionals: [command, folder, ...rest], values: { out } } =
    parseArgs({ args, allowPositionals: true, options: { out: { type: 'string' } } });
  if (rest.length || !(command === 'form' ? out && !folder : ['freeze', 'score'].includes(command!) && folder && !out)) throw new Error(USAGE);
  if (command === 'form') {
    await mkdir(dirname(out!), { recursive: true });
    await writeFile(out!, await readerForm(await loadKural(), await loadSources()), { flag: 'wx' });
  } else if (command === 'freeze') {
    console.log(`Frozen. Publish this checksum before you score, for example in a GitHub issue:\n${await freeze(folder!, await gitState('all'))}`);
  } else {
    const { frozen, checksum, answers, removed } = await checkFrozen(folder!, await gitState('all'));
    const manifest = await loadKural();
    const sets = readerSets(manifest, answers);
    const { runs, environment } = await measure(manifest, sets.flatMap(s => s.labels));
    const text = [INTRO,
      '## The answers', `Frozen at ${frozen.frozen_at} with commit ${frozen.commit}. Checksum of the frozen record: \`${checksum}\`.`,
      partial(answers), 'Removed or changed before the freeze:', removed.split(/\n+/).map(line => `> ${literal(line)}`).join('\n>\n'),
      '## Each reader', 'With pg_tamil, run D.', byReader(runs.find(r => r.system === 'D')!),
      renderKural(sets, runs, environment)].join('\n\n');
    await writeFile(join(folder!, REPORT), text, { flag: 'wx' });
    console.log(join(folder!, REPORT));
  }
}

if (import.meta.main) {
  try { await main(process.argv.slice(2)); } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
