import { readFile } from 'node:fs/promises';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { mulberry32 } from '@pg-tamil/harness/src/stats.ts';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { lineKeys, RULES_VERSION } from '@pg-tamil/wasm';
import { sameWords } from './align.ts';
import { compact, tamilWords } from './kural.ts';

export const SETS = [
  { name: 'tamil-line', category: 'exact', size: 200, title: 'Tamil, one full line' },
  { name: 'tamil-phrase', category: 'partial', size: 200, title: 'Tamil, two words from a line' },
  { name: 'tamil-joined', category: 'spacing', size: 200, title: 'Tamil, a line without its spaces' },
  { name: 'tamil-typo', category: 'typo', size: 200, title: 'Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண)' },
  { name: 'roman-line', category: 'tanglish', size: 400, title: 'Tanglish, one full line' },
  { name: 'roman-opening', category: 'tanglish', size: 200, title: 'Tanglish, the first two words of a kural' },
  { name: 'roman-typo', category: 'typo', size: 200, title: 'Tanglish, a line with one letter missing or swapped' },
  { name: 'tamil-couplet', category: 'cross_line', size: 200, title: 'Tamil, the whole kural' },
  { name: 'roman-couplet', category: 'cross_line', size: 200, title: 'Tanglish, the whole kural' },
  { name: 'tamil-absent', category: 'negative', size: 200, title: 'Tamil, a line of another work (Nālaṭiyār)' },
  { name: 'roman-absent', category: 'negative', size: 200, title: 'Tanglish, a line of another work (Nālaṭiyār)' },
  { name: 'roman-couplet-typo', category: 'cross_line', size: 200, title: 'Tanglish, the whole kural with two typing mistakes' },
  { name: 'roman-absent-pair', category: 'negative', size: 200, title: 'Tanglish, two neighbouring lines of another work (Nālaṭiyār)' },
  { name: 'roman-mixed', category: 'negative', size: 200, title: 'Tanglish, the first line of one kural and the second of another' },
] as const satisfies readonly { name: string; category: Label['category']; size: number; title: string }[];
export type SetName = (typeof SETS)[number]['name'];
export type QuerySet = { name: string; category: Label['category']; title: string; labels: Label[] };

export interface Sources {
  /** The two lines of each kural in Tamil, from the same project as `romanised`. Only the reader form shows them. */
  tamil: [string, string][];
  /** The two lines of each kural, as another project romanised them. */
  romanised: [string, string][];
  /** Lines of the Nālaṭiyār with at least three words, in order. Damaged lines between them are left out. */
  otherVerse: string[];
}

/** A file of `source/`. */
const source = (name: string) => readFile(new URL(`../source/${name}`, import.meta.url), 'utf8');

/** The verse lines of the Nālaṭiyār page. Lines with a character outside Tamil and simple punctuation are damaged or headings. */
export function parseVerse(html: string): string[] {
  const body = html.slice(html.indexOf('<h3> நாலடியார்</h3>'));
  const lines = body.split(/<br>/).map(part => part.replace(/<[^>]*>/g, '').trim().replace(/^\d+\.\s*/, ''))
    .filter(line => /^[\p{Script=Tamil}\s.,;?!-]+$/u.test(line)).map(tamilWords);
  return [...new Set(lines)].filter(line => line.split(' ').length >= 3);
}

/** A table with the number and the two lines of each kural. */
const loadLines = async (name: string) =>
  (await source(name)).trimEnd().split('\n').map((row, i): [string, string] => {
    const [number, first, second] = row.split('\t');
    if (number !== String(i + 1) || !first || !second) throw new Error(`${name}: bad row ${i + 1}`);
    return [first, second];
  });

export async function loadSources(): Promise<Sources> {
  return {
    tamil: await loadLines('tamil.tsv'),
    romanised: await loadLines('romanised.tsv'),
    otherVerse: parseVerse(await source('pmuni0016.html')),
  };
}

type Random = () => number;
type Target = { song: string; line: number };
type Draft = { query: string; song?: string; accept?: () => Target[]; couplet?: boolean };

const pick = <T>(random: Random, items: readonly T[]) => items[Math.floor(random() * items.length)]!;

function shuffled<T>(random: Random, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const CONFUSED = ['ரற', 'லளழ', 'னண'];

/** Swaps one letter for one that sounds alike. */
function tamilTypo(random: Random, text: string): string | undefined {
  const places = [...text].flatMap((c, i) => {
    const group = CONFUSED.find(g => g.includes(c));
    return group ? [{ i, others: [...group].filter(o => o !== c) }] : [];
  });
  if (!places.length) return undefined;
  const { i, others } = pick(random, places);
  return text.slice(0, i) + pick(random, others) + text.slice(i + 1);
}

/** No independent romanisation of the Nālaṭiyār exists here, so pg_tamil's own rules spell it. */
function romanKey(text: string): string {
  const keys = lineKeys(text, RULES_VERSION);
  if (!keys.ok) throw new Error(`No keys for ${text}`);
  return keys.value.roman_key;
}

/** Drops one letter inside a word, or swaps it with the next one. */
function romanTypo(random: Random, text: string): string | undefined {
  const places = [...text.matchAll(/(?<=[a-z])[a-z](?=[a-z]{2})/g)].map(m => m.index);
  if (!places.length) return undefined;
  const i = pick(random, places);
  return random() < 0.5 || text[i] === text[i + 1]
    ? text.slice(0, i) + text.slice(i + 1)
    : text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
}

/**
 * Builds every set. The same sources and round always give the same queries, and no set repeats a
 * query of an earlier round. `all` skips the sampling.
 */
export function buildSets(manifest: EditionManifest, { romanised, otherVerse }: Sources, { round = 1, all = false } = {}): QuerySet[] {
  const lines = manifest.songs.flatMap((song, k) => song.lines.map(({ line_no, text }, j) => ({
    song: song.song_number, line: line_no, text, joined: compact(text),
    // A few romanised lines are damaged at the source (U+FFFD). They give no query.
    roman: romanised[k]![j]!.toLowerCase().replace(/\?$/, ''),
  })));
  const spelled = lines.filter(l => /^[a-z ]+$/.test(l.roman));
  const pairs = (test: (first: Line, second: Line) => boolean) => spelled.flatMap(first => {
    const second = first.line === 1 && spelled.find(l => l.song === first.song && l.line === 2);
    return second && test(first, second) ? [first, second] : [];
  });
  // Lines need the same break in both editions. Whole kurals only need the same words.
  const romanLines = pairs((a, b) => sameWords(a.text, a.roman) && sameWords(b.text, b.roman));
  const romanKurals = pairs((a, b) => sameWords(`${a.text} ${b.text}`, `${a.roman} ${b.roman}`));
  type Line = (typeof lines)[number];
  const real = new Set(lines.flatMap(l => [l.text, l.roman]));
  const where = (test: (l: Line) => boolean): Target[] =>
    lines.filter(test).map(({ song, line }) => ({ song, line }));
  // Some kurals share a line, so every line with the same words is a right answer.
  const sameText = (joined: string) => () => where(l => l.joined === joined);
  // A phrase has to start where a word starts. Its spacing does not matter.
  const starts = (field: 'text' | 'roman') => lines.map(l => {
    const words = l[field].split(' ');
    return { song: l.song, line: l.line, from: words.map((_, i) => words.slice(i).join('')) };
  });
  const phrases = { text: starts('text'), roman: starts('roman') };
  const phrase = (field: 'text' | 'roman', query: string) => (): Target[] => {
    const wanted = compact(query);
    return phrases[field].filter(l => l.from.some(f => f.startsWith(wanted))).map(({ song, line }) => ({ song, line }));
  };
  const couplets = (field: 'text' | 'roman', from: Line[]) => from.filter(l => l.line === 1).flatMap(first => {
    const second = from.find(l => l.song === first.song && l.line === 2);
    return second ? [{ query: `${first[field]} ${second[field]}`, song: first.song, couplet: true }] : [];
  });
  const typo = (query: string | undefined, l: Line): Draft[] =>
    query === undefined || real.has(query) ? [] : [{ query, song: l.song, accept: sameText(l.joined) }];

  const absent = otherVerse.filter(verse => !lines.some(l => l.joined.includes(compact(verse)) || compact(verse).includes(l.joined)));

  const drafts: Record<SetName, (random: Random) => Draft[]> = {
    'tamil-line': () => lines.map(l => ({ query: l.text, song: l.song, accept: sameText(l.joined) })),
    'tamil-phrase': random => lines.flatMap(l => {
      const words = l.text.split(' ');
      const start = Math.floor(random() * (words.length - 1));
      const query = words.slice(start, start + 2).join(' ');
      return query.length < 10 ? [] : [{ query, song: l.song, accept: phrase('text', query) }];
    }),
    'tamil-joined': () => lines.map(l => ({ query: l.joined, song: l.song, accept: sameText(l.joined) })),
    'tamil-typo': random => lines.flatMap(l => typo(tamilTypo(random, l.text), l)),
    'roman-line': () => romanLines.map(l => ({ query: l.roman, song: l.song, accept: sameText(l.joined) })),
    'roman-opening': () => romanKurals.filter(l => l.line === 1).flatMap(l => {
      const query = l.roman.split(' ').slice(0, 2).join(' ');
      return query.length < 10 ? [] : [{ query, song: l.song, accept: phrase('roman', query) }];
    }),
    'roman-typo': random => romanLines.flatMap(l => typo(romanTypo(random, l.roman), l)),
    'tamil-couplet': () => couplets('text', lines),
    'roman-couplet': () => couplets('roman', romanKurals),
    'tamil-absent': () => absent.map(query => ({ query })),
    'roman-absent': () => absent.map(text => ({ query: romanKey(text) })),
    'roman-couplet-typo': random => couplets('roman', romanKurals).flatMap(c => {
      const query = romanTypo(random, romanTypo(random, c.query) ?? '');
      return query === undefined || query === c.query ? [] : [{ ...c, query }];
    }),
    'roman-absent-pair': () => otherVerse.slice(1).flatMap((second, i) => {
      const first = otherVerse[i]!;
      return absent.includes(first) && absent.includes(second) ? [{ query: `${romanKey(first)} ${romanKey(second)}` }] : [];
    }),
    'roman-mixed': random => {
      const seconds = shuffled(random, romanKurals.filter(l => l.line === 2));
      return romanKurals.filter(l => l.line === 1).flatMap((first, i) => {
        const second = seconds[i]!;
        // Two kurals with a line in common could make a real one.
        const real = lines.some(l => l.joined === first.joined && lines.some(o => o.song === l.song && o.joined === second.joined));
        return real ? [] : [{ query: `${first.roman} ${second.roman}` }];
      });
    },
  };

  return SETS.map((set, n) => {
    const random = mulberry32(n + 1);
    const seen = new Set<string>();
    const chosen = shuffled(random, drafts[set.name](random))
      .filter(({ query }) => !seen.has(query) && seen.add(query)).slice(...(all ? [0] : [(round - 1) * set.size, round * set.size]));
    if (chosen.length < set.size) throw new Error(`${set.name}: only ${chosen.length} of ${set.size} queries left in round ${round}`);
    const labels = chosen.map(({ query, song, accept = () => [], couplet }, i): Label => {
      const id = `${set.name}-${String(i + 1).padStart(3, '0')}`;
      return {
        id, query, category: set.category, split: 'dev', song_family: song ?? `neg-${id}`,
        edition_code: manifest.code, edition_revision: manifest.revision,
        accept: accept().map(a => ({ song_number: a.song, line_no: a.line, spans: [] })),
        accept_song: couplet ? { song_number: song!, supporting_lines: [1, 2] } : null,
        confusable: [], annotator: 'script', review: { state: 'proposed', votes: [] }, alias_served: false,
      };
    });
    return { ...set, labels };
  });
}
