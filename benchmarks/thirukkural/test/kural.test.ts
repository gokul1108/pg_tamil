import { describe, expect, test } from 'vitest';
import { compact, loadKural, parseKural } from '../src/kural.ts';
import { buildSets, loadSources, SETS } from '../src/queries.ts';

const manifest = await loadKural();
const line = (kural: number, no: number) => manifest.songs[kural - 1]!.lines[no - 1]!.text;
const sources = await loadSources();
const sets = buildSets(manifest, sources);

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

  test('claim no review', () => {
    for (const l of sets.flatMap(s => s.labels)) expect(l.review).toEqual({ state: 'proposed', votes: [] });
  });

  test('accept every line that holds the original words', () => {
    const lines = manifest.songs.flatMap(s => s.lines.map(l => ({ key: `${s.song_number}/${l.line_no}`, text: compact(l.text) })));
    for (const name of ['tamil-line', 'tamil-phrase', 'tamil-joined']) {
      for (const l of sets.find(s => s.name === name)!.labels) {
        const wanted = lines.filter(x => name === 'tamil-phrase' ? x.text.includes(compact(l.query)) : x.text === compact(l.query));
        expect(l.accept.map(a => `${a.song_number}/${a.line_no}`)).toEqual(wanted.map(x => x.key));
        expect(wanted.length).toBeGreaterThan(0);
      }
    }
  });

  test('accept both kurals that share a line', () => {
    const shared = sets.find(s => s.name === 'roman-line')!;
    // 54 and 988 end alike. The pool, not the sample, has to know that.
    expect(compact(line(54, 2))).toBe(compact(line(988, 2)));
    for (const l of shared.labels) {
      if (l.accept.some(a => a.song_number === '54' && a.line_no === 2)) expect(l.accept).toHaveLength(2);
    }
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

  test('negatives occur in no kural', () => {
    const all = manifest.songs.flatMap(s => s.lines.map(l => compact(l.text)));
    for (const l of sets.find(s => s.name === 'tamil-absent')!.labels) {
      expect(all.some(text => text.includes(compact(l.query)) || compact(l.query).includes(text))).toBe(false);
      expect(l.accept).toEqual([]);
    }
  });
});
