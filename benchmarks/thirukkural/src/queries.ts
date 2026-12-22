import { readFile } from 'node:fs/promises';
import type { Label } from '@pg-tamil/harness/src/labels.ts';
import { mulberry32 } from '@pg-tamil/harness/src/stats.ts';
import type { EditionManifest } from '@pg-tamil/importer/source';
import { lineKeys, RULES_VERSION } from '@pg-tamil/wasm';
import { compact } from './kural.ts';

/** `independent`: the text of the query was written by someone else, not derived by this script. */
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
] as const satisfies readonly { name: string; category: Label['category']; size: number; title: string }[];
export type SetName = (typeof SETS)[number]['name'];
export type QuerySet = (typeof SETS)[number] & { labels: Label[] };

export interface Sources {
  /** The two lines of each kural, as another project romanised them. */
  romanised: [string, string][];
  otherVerse: string[];
}

const source = (name: string) => readFile(new URL(`../source/${name}`, import.meta.url), 'utf8');

export async function loadSources(): Promise<Sources> {
  const rows = (await source('romanised.tsv')).trimEnd().split('\n').map(row => row.split('\t'));
  return {
    romanised: rows.map(([number, first, second], i) => {
      if (number !== String(i + 1) || !first || !second) throw new Error(`romanised.tsv: bad row ${i + 1}`);
      return [first, second];
    }),
    otherVerse: (await source('other-verse.txt')).trimEnd().split('\n'),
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

/** Drops one letter inside a word, or swaps it with the next one. */
function romanTypo(random: Random, text: string): string | undefined {
  const places = [...text.matchAll(/(?<=[a-z])[a-z](?=[a-z]{2})/g)].map(m => m.index);
  if (!places.length) return undefined;
  const i = pick(random, places);
  return random() < 0.5 || text[i] === text[i + 1]
    ? text.slice(0, i) + text.slice(i + 1)
    : text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
}

/** Builds every set. The same sources always give the same queries. */
export function buildSets(manifest: EditionManifest, { romanised, otherVerse }: Sources): QuerySet[] {
  const lines = manifest.songs.flatMap((song, k) => song.lines.map(({ line_no, text }, j) => ({
    song: song.song_number, line: line_no, text, joined: compact(text),
    // A few romanised lines are damaged at the source (U+FFFD). They give no query.
    roman: romanised[k]![j]!.toLowerCase().replace(/\?$/, ''),
  })));
  const romanLines = lines.filter(l => /^[a-z ]+$/.test(l.roman));
  const real = new Set(lines.flatMap(l => [l.text, l.roman]));
  const where = (test: (l: (typeof lines)[number]) => boolean): Target[] =>
    lines.filter(test).map(({ song, line }) => ({ song, line }));
  // Some kurals share a line, so every line with the same words is a right answer.
  const sameText = (joined: string) => () => where(l => l.joined === joined);
  const couplets = (field: 'text' | 'roman', from: typeof lines) => from.filter(l => l.line === 1).flatMap(first => {
    const second = from.find(l => l.song === first.song && l.line === 2);
    return second ? [{ query: `${first[field]} ${second[field]}`, song: first.song, couplet: true }] : [];
  });
  const typo = (query: string | undefined, l: (typeof lines)[number]): Draft[] =>
    query === undefined || real.has(query) ? [] : [{ query, song: l.song, accept: sameText(l.joined) }];

  const drafts: Record<SetName, (random: Random) => Draft[]> = {
    'tamil-line': () => lines.map(l => ({ query: l.text, song: l.song, accept: sameText(l.joined) })),
    'tamil-phrase': random => lines.flatMap(l => {
      const words = l.text.split(' ');
      const start = Math.floor(random() * (words.length - 1));
      const query = words.slice(start, start + 2).join(' ');
      return query.length < 10 ? [] : [{ query, song: l.song, accept: () => where(x => x.joined.includes(compact(query))) }];
    }),
    'tamil-joined': () => lines.map(l => ({ query: l.joined, song: l.song, accept: sameText(l.joined) })),
    'tamil-typo': random => lines.flatMap(l => typo(tamilTypo(random, l.text), l)),
    'roman-line': () => romanLines.map(l => ({ query: l.roman, song: l.song, accept: sameText(l.joined) })),
    'roman-opening': () => romanLines.filter(l => l.line === 1).flatMap(l => {
      const query = l.roman.split(' ').slice(0, 2).join(' ');
      return query.length < 10 ? [] : [{ query, song: l.song, accept: () => where(x => compact(x.roman).includes(compact(query))) }];
    }),
    'roman-typo': random => romanLines.flatMap(l => typo(romanTypo(random, l.roman), l)),
    'tamil-couplet': () => couplets('text', lines),
    'roman-couplet': () => couplets('roman', romanLines),
    'tamil-absent': () => otherVerse.map(query => ({ query })),
    // Spelled with pg_tamil's own rules, which makes a wrong match as easy as possible for pg_tamil.
    'roman-absent': () => otherVerse.map(text => {
      const keys = lineKeys(text, RULES_VERSION);
      if (!keys.ok) throw new Error(`No keys for ${text}`);
      return { query: keys.value.roman_key };
    }),
  };

  return SETS.map((set, n) => {
    const random = mulberry32(n + 1);
    const seen = new Set<string>();
    const chosen = shuffled(random, drafts[set.name](random))
      .filter(({ query }) => !seen.has(query) && seen.add(query)).slice(0, set.size);
    if (chosen.length < set.size) throw new Error(`${set.name}: only ${chosen.length} of ${set.size} queries`);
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
