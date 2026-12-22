import { describe, expect, test } from 'vitest';
import { compact, loadKural, parseKural } from '../src/kural.ts';
import { sameWords } from '../src/align.ts';
import { respell } from '../src/diagnose.ts';
import { buildSets, loadSources, SETS, type SetName } from '../src/queries.ts';

const manifest = await loadKural();
const line = (kural: number, no: number) => manifest.songs[kural - 1]!.lines[no - 1]!.text;
const sources = await loadSources();
const sets = buildSets(manifest, sources);
const pool = buildSets(manifest, sources, { all: true });
const from = (all: typeof sets, name: SetName) => all.find(s => s.name === name)!.labels;
const answers = (l: (typeof sets)[number]['labels'][number]) => l.accept.map(a => `${a.song_number}/${a.line_no}`);

describe('the Project Madurai page', () => {
  test('gives 1,330 kurals of two Tamil lines', () => {
    expect(manifest.songs.map(s => s.song_number)).toEqual(Array.from({ length: 1330 }, (_, i) => String(i + 1)));
    for (const { lines } of manifest.songs) {
      expect(lines.map(l => l.line_no)).toEqual([1, 2]);
      for (const { text } of lines) expect(text).toMatch(/^[஀-௿]+( [஀-௿]+)*$/);
    }
  });

  test('keeps the first and last kural', () => {
    expect(line(1, 1)).toBe('அகர முதல எழுத்தெல்லாம் ஆதி');
    expect(line(1, 2)).toBe('பகவன் முதற்றே உலகு');
    expect(line(1330, 2)).toBe('கூடி முயங்கப் பெறின்');
  });

  test('leaves headings, stray marks and misprinted numbers out', () => {
    expect(line(41, 1)).toBe('இல்வாழ்வான் என்பான் இயல்புடைய மூவர்க்கும்'); // three headings before it
    expect(line(72, 1)).toBe('அன்பிலார் எல்லாம் தமக்குரியர் அன்புடையார்'); // printed as a second 71
    expect(line(927, 2)).toBe('கள்ளொற்றிக் கண்சாய் பவர்'); // printed with a trailing 3
    expect(line(1169, 1)).toMatch(/^கொடியார் /); // printed after a stray >
  });

  test('is refused when a kural is missing', () => {
    const row = 'ஒன்று இரண்டு<br>\nமூன்று நான்கு <td valign=bottom> 1</tr>';
    expect(() => parseKural(`<h2>திருக்குறள்</h2>${row}`)).toThrow('Expected 1330 kurals, found 1');
  });
});

describe('the query sets', () => {
  test('have the declared sizes, unique ids and unique queries', () => {
    expect(sets.map(s => [s.name, s.labels.length])).toEqual(SETS.map(s => [s.name, s.size]));
    const labels = sets.flatMap(s => s.labels);
    expect(new Set(labels.map(l => l.id)).size).toBe(labels.length);
    for (const { labels } of sets) expect(new Set(labels.map(l => l.query)).size).toBe(labels.length);
  });

  test('are the same on every run', () => {
    expect(buildSets(manifest, sources)).toEqual(sets);
  });

  test('never repeat a query of an earlier round', () => {
    const second = buildSets(manifest, sources, { round: 2 });
    for (const [i, { labels }] of second.entries()) {
      const first = new Set(sets[i]!.labels.map(l => l.query));
      expect(labels).toHaveLength(SETS[i]!.size);
      expect(labels.filter(l => first.has(l.query))).toEqual([]);
    }
    expect(() => buildSets(manifest, sources, { round: 7 })).toThrow('queries left in round 7');
  });

  test('claim no review', () => {
    for (const l of sets.flatMap(s => s.labels)) expect(l.review).toEqual({ state: 'proposed', votes: [] });
  });

  test('accept every line that holds the original words', () => {
    const lines = manifest.songs.flatMap(s => s.lines.map(l => ({ key: `${s.song_number}/${l.line_no}`, text: compact(l.text) })));
    for (const name of ['tamil-line', 'tamil-joined'] as const) {
      for (const l of from(sets, name)) {
        const wanted = lines.filter(x => x.text === compact(l.query));
        expect(l.accept.map(a => `${a.song_number}/${a.line_no}`)).toEqual(wanted.map(x => x.key));
        expect(wanted.length).toBeGreaterThan(0);
      }
    }
  });

  test('accept both kurals that share a line', () => {
    expect(answers(from(pool, 'tamil-line').find(l => l.query === line(54, 2))!)).toEqual(['54/2', '988/2']);
    expect(answers(from(pool, 'roman-line').find(l => l.query === 'theeraa itumpai tharum')!)).toEqual(['508/2', '510/2']);
  });

  test('a phrase starts at a word, whatever its spacing', () => {
    // 706 has "katuththadhu kaattum", which only contains the letters of "atuththadhu kaattum".
    expect(sources.romanised[705]!.join(' ')).toMatch(/Katuththadhu Kaattum/);
    expect(answers(from(pool, 'roman-opening').find(l => l.query === 'atuththadhu kaattum')!)).toEqual(['706/1']);
    for (const l of [...from(pool, 'tamil-phrase'), ...from(pool, 'roman-opening')]) {
      expect(answers(l).some(a => a.startsWith(`${l.song_family}/`))).toBe(true);
    }
  });

  test('leave out romanised lines that break elsewhere', () => {
    const lineKurals = new Set([...from(pool, 'roman-line'), ...from(pool, 'roman-typo')].map(l => l.song_family));
    const wholeKurals = new Set(from(pool, 'roman-couplet').map(l => l.song_family));
    for (const shifted of ['34', '205', '398', '895']) expect(lineKurals.has(shifted)).toBe(false);
    expect(wholeKurals.has('398')).toBe(true); // the same words, only broken elsewhere
    expect(wholeKurals.has('74')).toBe(false); // its last word is missing
    expect(lineKurals.size).toBeGreaterThan(1100);
  });

  test('use the independent romanisation, without its damaged lines', () => {
    const known = new Set(sources.romanised.flat().map(s => s.toLowerCase().replace(/\?$/, '')));
    for (const l of sets.find(s => s.name === 'roman-line')!.labels) {
      expect(known.has(l.query)).toBe(true);
      expect(l.query).toMatch(/^[a-z]+( [a-z]+)*$/);
    }
  });

  test('typos change the text and no typo is another real line', () => {
    const real = new Set([...manifest.songs.flatMap(s => s.lines.map(l => l.text)), ...sources.romanised.flat().map(s => s.toLowerCase())]);
    for (const name of ['tamil-typo', 'roman-typo']) {
      for (const l of sets.find(s => s.name === name)!.labels) expect(real.has(l.query)).toBe(false);
    }
  });

  test('negatives occur in no kural and accept nothing', () => {
    const all = manifest.songs.flatMap(s => s.lines.map(l => compact(l.text)));
    for (const l of from(sets, 'roman-absent')) {
      expect(l.query).toMatch(/^[a-z ]+$/);
      expect(l.accept).toEqual([]);
    }
    for (const l of from(sets, 'tamil-absent')) {
      expect(all.some(text => text.includes(compact(l.query)) || compact(l.query).includes(text))).toBe(false);
      expect(l.accept).toEqual([]);
    }
  });

  test('mixed queries take a first and a second line that no kural has together', () => {
    const real = (text: string) => text.toLowerCase().replace(/\?$/, '');
    const pairs = sources.romanised.map(pair => pair.map(real) as [string, string]);
    for (const l of from(sets, 'roman-mixed')) {
      expect(pairs.some(([a]) => l.query.startsWith(`${a} `))).toBe(true);
      expect(pairs.some(([, b]) => l.query.endsWith(` ${b}`))).toBe(true);
      expect(pairs.some(([a, b]) => l.query === `${a} ${b}`)).toBe(false);
      expect([l.accept, l.accept_song]).toEqual([[], null]);
    }
  });
});

test('sameWords compares word counts and consonants', () => {
  expect(sameWords('பகவன் முதற்றே உலகு', 'pakavan mudhatre ulaku')).toBe(true);
  expect(sameWords('பகவன் முதற்றே உலகு', 'mudhatre ulaku')).toBe(false);
  expect(sameWords('எழுமையும் ஏமாப் புடைத்து', 'oruvarku ezhumaiyum emaap')).toBe(false);
});

test('respell writes the glide as y and leaves other vowels alone', () => {
  expect(respell('poiyaamai vaaimai')).toBe('poyyaamai vaaymai');
  expect(respell('ilaiya kathai')).toBe('ilaiya kathai');
});
