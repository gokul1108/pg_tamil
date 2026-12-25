import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, test } from 'vitest';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { loadKural } from '../src/kural.ts';
import { loadSources, type Sources } from '../src/queries.ts';
import { byReader, readAnswers, readerForm, readerSets } from '../src/readers.ts';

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
  ])('are refused %s', (_, row, message) => {
    expect(() => readAnswers('a.csv', csv(row))).toThrow(message);
  });

  test('are refused with other columns', () => {
    expect(() => readAnswers('a.csv', 'query,name\nx,y\n')).toThrow('a.csv: expected the columns');
  });
});

describe('the query sets', () => {
  const answers = () => readAnswers('a.csv', csv(
    'r1,2026-12-27,memory,1,,agara mudhala', 'r1,2026-12-27,shown,391,,karka kasadara',
    'r2,2026-12-28,shown,2,,katradhanal', 'r2,2026-12-28,absent,,,some other song'));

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

describe('the form', () => {
  let html: string;
  let verses: [number, string, string][];
  beforeAll(async () => {
    html = await readerForm(manifest, sources);
    verses = JSON.parse(/<script type="application\/json" id="verses">(.*?)<\/script>/s.exec(html)![1]!);
  });

  test('shows whole kurals in Tamil, without the damaged ones', () => {
    expect(verses.length).toBeGreaterThan(1200);
    for (const [number, first, second] of verses) {
      expect([first, second]).toEqual(manifest.songs[number - 1]!.lines.map(l => l.text));
    }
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

  test('has its place for the verses filled', async () => {
    expect(await readFile(new URL('../reader-form.html', import.meta.url), 'utf8')).toContain('[/*verses*/]');
    expect(html).not.toContain('/*verses*/');
  });
});
