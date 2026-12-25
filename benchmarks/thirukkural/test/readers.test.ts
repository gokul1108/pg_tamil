import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { compact, loadKural, tamilWords } from '../src/kural.ts';
import { loadSources, type Sources } from '../src/queries.ts';
import { byReader, checkFrozen, freeze, readAnswers, readerForm, readerSets } from '../src/readers.ts';

let manifest: EditionManifest;
let sources: Sources;
beforeAll(async () => { [manifest, sources] = [await loadKural(), await loadSources()]; });

const HEADER = 'reader,agreed_on,task,kural,note,query';
const csv = (...rows: string[]) => [HEADER, ...rows].join('\n') + '\n';

describe('the answers of a reader', () => {
  test('are read from the file that the form saves', () => {
    const file = '\ufeff"reader","agreed_on","task","kural","note","query"\r\n'
      + '"k7mq2","2026-12-27","shown","391","","karka kasadara"\r\n'
      + '"k7mq2","2026-12-27","absent","","","a ""quoted"", line"\r\n';
    expect(readAnswers('a.csv', file)).toEqual([
      { reader: 'k7mq2', task: 'shown', kural: '391', query: 'karka kasadara' },
      { reader: 'k7mq2', task: 'absent', kural: '', query: 'a "quoted", line' },
    ]);
  });

  test.each([
    ['without consent', 'r1,,shown,1,,agara', 'a.csv, row 1: no date of agreement'],
    ['of an unknown task', 'r1,2026-12-27,other,1,,agara', 'a.csv, row 1: unknown task'],
    ['with an empty query', 'r1,2026-12-27,shown,1,, ', 'a.csv, row 1: empty query'],
    ['from memory without a number', 'r1,2026-12-27,memory,,அகர முதல,agara', 'a.csv, row 1: write the number of the kural (note: அகர முதல)'],
    ['with a number that does not exist', 'r1,2026-12-27,memory,1331,,agara', 'a.csv, row 1: write the number of the kural'],
    ['of an absent text with a number', 'r1,2026-12-27,absent,5,,agara', 'a.csv, row 1: an absent text has no number'],
    ['without a reader code', ',2026-12-27,shown,1,,agara', 'a.csv, row 1: no reader code'],
    ['with a code that a spreadsheet changed', '1.00E+05,2026-12-27,shown,1,,agara', 'a.csv, row 1: no reader code'],
    ['with a date that does not exist', 'r1,2026-02-31,shown,1,,agara', 'a.csv, row 1: no date of agreement'],
    ['with a date that a spreadsheet changed', 'r1,27/12/2026,shown,1,,agara', 'a.csv, row 1: no date of agreement'],
    ['without a word to search for', 'r1,2026-12-27,shown,1,,???', 'a.csv, row 1: EmptyQuery'],
    ['with more than 200 characters', `r1,2026-12-27,shown,1,,${'a'.repeat(201)}`, 'a.csv, row 1: QueryTooLong'],
    ['with a line break', 'r1,2026-12-27,shown,1,,"agara\n## Heading"', 'a.csv, row 1: line break'],
  ])('are refused %s', (_, row, message) => {
    expect(() => readAnswers('a.csv', csv(row))).toThrow(message);
  });

  test('are refused when a file has more than one reader, or more answers than the form asks for', () => {
    expect(() => readAnswers('a.csv', csv('r1,2026-12-27,shown,1,,agara', 'r2,2026-12-27,shown,2,,katra'))).toThrow('a.csv: more than one reader');
    const four = [1, 2, 3, 4].map(n => `r1,2026-12-27,memory,${n},,agara`);
    expect(readAnswers('a.csv', csv(...four.slice(1)))).toHaveLength(3);
    expect(() => readAnswers('a.csv', csv(...four))).toThrow('a.csv: 4 answers for "memory", the form asks for 3');
  });

  test('are refused with other columns', () => {
    expect(() => readAnswers('a.csv', 'query,name\nx,y\n')).toThrow('a.csv: expected the columns');
  });
});

describe('the query sets', () => {
  const answers = () => [
    ...readAnswers('a.csv', csv('r1,2026-12-27,memory,1,,agara mudhala', 'r1,2026-12-27,shown,391,,karka kasadara')),
    ...readAnswers('b.csv', csv('r2,2026-12-28,shown,2,,katradhanal', 'r2,2026-12-28,absent,,,some other song'))];

  test('accept the whole kural, or nothing for an absent text', () => {
    const sets = readerSets(manifest, answers());
    expect(sets.map(s => [s.name, s.category, s.labels.length])).toEqual([
      ['memory', 'cross_line', 1], ['shown', 'cross_line', 2], ['absent', 'negative', 1]]);
    expect(sets[1]!.labels[0]).toMatchObject({
      id: 'shown-001', query: 'karka kasadara', song_family: '391', accept: [], annotator: 'r1',
      accept_song: { song_number: '391', supporting_lines: [1, 2] } });
    expect(sets[2]!.labels[0]).toMatchObject({ song_family: 'neg-absent-001', accept_song: null, annotator: 'r2' });
  });

  test('leave out a task that nobody did', () => {
    expect(readerSets(manifest, answers().filter(a => a.task !== 'memory')).map(s => s.name)).toEqual(['shown', 'absent']);
  });

  test('count each reader', () => {
    const labels = readerSets(manifest, answers()).flatMap(s => s.labels);
    const run = { system: 'D', outcomes: labels.map(label => ({ label, ms: 1, result: {
      status: 'ok' as const, candidates: [], lines: [],
      songs: [{ song_number: '391', supporting_lines: [1], score: 6000 }] } })) };
    expect(byReader(run)).toBe([
      '| Reader | Searches for a kural | Right kural first | Searches for an absent text | Wrong answers |',
      '| --- | --- | --- | --- | --- |',
      '| r1 | 2 | 1 | 0 | 0 |', '| r2 | 1 | 0 | 1 | 1 |'].join('\n'));
  });
});

describe('the freeze', () => {
  const git = { sha: 'abc123', dirty: false };
  let folder: string;
  const put = (name: string, text: string) => writeFile(join(folder, name), text);
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'readers-'));
    await put('a.csv', csv('r1,2026-12-27,shown,391,,karka kasadara'));
    await put('b.csv', csv('r2,2026-12-28,absent,,,some other song'));
    await put('removed.txt', 'nothing\n');
  });
  afterEach(() => rm(folder, { recursive: true }));

  test('keeps the files and the version of the search', async () => {
    const checksum = await freeze(folder, git);
    const { frozen, answers, removed, ...rest } = await checkFrozen(folder, git);
    expect(rest.checksum).toBe(checksum);
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(frozen).toMatchObject({ commit: 'abc123' });
    expect(Object.keys(frozen.files)).toEqual(['a.csv', 'b.csv', 'removed.txt']);
    expect(answers.map(a => a.reader)).toEqual(['r1', 'r2']);
    expect(removed).toBe('nothing');
  });

  test('happens once, from a clean checkout, with a note of what was removed', async () => {
    await expect(freeze(folder, { ...git, dirty: true })).rejects.toThrow('uncommitted');
    await rm(join(folder, 'removed.txt'));
    await expect(freeze(folder, git)).rejects.toThrow('removed.txt');
    await put('removed.txt', ' \n');
    await expect(freeze(folder, git)).rejects.toThrow('removed.txt');
    await put('removed.txt', 'nothing');
    await freeze(folder, git);
    await expect(freeze(folder, git)).rejects.toThrow('already frozen');
  });

  test.each([
    ['a changed answer', () => put('a.csv', csv('r1,2026-12-27,shown,391,,karka')), 'a.csv has changed'],
    ['a new file', () => put('c.csv', csv('r3,2026-12-27,shown,1,,agara')), 'c.csv has changed'],
    ['a missing file', () => rm(join(folder, 'b.csv')), 'b.csv has changed'],
    ['a changed note', () => put('removed.txt', 'one row'), 'removed.txt has changed'],
    ['an earlier score', () => put('report.md', ''), 'has been scored'],
  ])('stops the score after %s', async (_, change, message) => {
    await freeze(folder, git);
    await change();
    await expect(checkFrozen(folder, git)).rejects.toThrow(message);
  });

  test('stops the score with another version of the search, and without a freeze', async () => {
    await expect(checkFrozen(folder, git)).rejects.toThrow('study:freeze');
    await freeze(folder, git);
    await expect(checkFrozen(folder, { sha: 'def456', dirty: false })).rejects.toThrow('abc123');
    await expect(checkFrozen(folder, { sha: 'abc123', dirty: true })).rejects.toThrow('uncommitted');
  });

  test('refuses the same reader in two files', async () => {
    await put('a copy.csv', await readFile(join(folder, 'a.csv'), 'utf8'));
    await expect(freeze(folder, git)).rejects.toThrow('a.csv: reader r1 is also in a copy.csv');
  });
});

describe('the form', () => {
  let html: string;
  let verses: [number, string, string][];
  let study: { tasks: Record<string, number>; verses: typeof verses; licence: string };
  beforeAll(async () => {
    html = await readerForm(manifest, sources);
    study = JSON.parse(/<script type="application\/json" id="study">(.*?)<\/script>/s.exec(html)![1]!);
    verses = study.verses;
  });

  test('shows whole kurals from the openly licensed copy, spelled like the text that is searched', () => {
    expect(verses.length).toBeGreaterThan(1200);
    for (const [number, ...lines] of verses) {
      expect(lines).toEqual(sources.tamil[number - 1]);
      expect(compact(tamilWords(lines.join(' ')))).toBe(compact(manifest.songs[number - 1]!.raw_text.replace('\n', ' ')));
    }
  });

  test('leaves out damaged kurals', () => {
    const numbers = new Set(verses.map(([number]) => number));
    // 154 has a damaged word in both copies, 50 only in the searched one, 1117 only in the other one.
    // 434 has the same misprint in both. 976 has a word broken in two.
    for (const damaged of [50, 154, 434, 976, 1117]) expect(numbers).not.toContain(damaged);
    // No Tamil word starts with a consonant that has no vowel.
    for (const [number, ...lines] of verses) expect(lines.join(' '), `kural ${number}`).not.toMatch(/(^| )[\u0b95-\u0bb9]\u0bcd/);
  });

  test('shows no kural in Latin letters', () => {
    const page = html.toLowerCase();
    for (const [first] of sources.romanised) {
      expect(page).not.toContain(first.toLowerCase().split(' ').slice(0, 2).join(' '));
    }
  });

  test('sends nothing and loads nothing', () => {
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|<form[^>]*action|<link|<img|<script[^>]*src|@import|url\(/);
    expect(html).toContain(`http-equiv="Content-Security-Policy" content="default-src 'none'`);
  });

  test('asks for the number of answers that the scorer accepts', () => {
    expect(study.tasks).toEqual({ memory: 3, shown: 8, absent: 3 });
  });

  test('names the source of the verses and carries its licence', () => {
    expect(html).toContain('github.com/tk120404/thirukkural');
    expect(study.licence).toMatch(/^Apache License\s+Version 2\.0, January 2004/);
    expect(study.licence).toContain('END OF TERMS AND CONDITIONS');
    expect(html).not.toMatch(/madurai|kalyanasundaram/i);
  });
});
