import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Category, Label } from '@pg-tamil/harness/src/labels.ts';

// Synthetic labels and editions for the Q.4 split and freeze-check tests.

const approved: Label['review'] = {
  state: 'approved',
  votes: [
    { reviewer: 'r01', verdict: 'accept' },
    { reviewer: 'r02', verdict: 'accept' },
  ],
};

export function label(id: string, category: Category, family: string, overrides: Partial<Label> = {}): Label {
  const negative = category === 'negative';
  return {
    id,
    query: `query ${id}`,
    category,
    split: 'dev',
    song_family: negative ? `neg-${id}` : family,
    edition_code: 'synthetic-edition',
    edition_revision: '2026-12-14',
    accept: negative ? [] : [{ song_number: family, line_no: 1, spans: [] }],
    accept_song: null,
    confusable: [],
    annotator: 'r03',
    review: approved,
    alias_served: false,
    ...overrides,
  };
}

export const songNumbers = (count: number) => ['6', ...Array.from({ length: count }, (_, i) => `S${String(i + 1).padStart(3, '0')}`)];

export type DatasetOptions = {
  /** Song families besides family 6. */
  songs: number;
  /** Labels of each category in every song family, family 6 included. */
  perSong: Partial<Record<Exclude<Category, 'negative'>, number>>;
  negatives: number;
  /** Annotator of the labels of each family; defaults to rotating r03..r07. */
  annotator?: (family: string, index: number) => string;
};

/** Approved, double-reviewed labels: `perSong` of each class in every song family, plus negatives. */
export function dataset({ songs, perSong, negatives, annotator }: DatasetOptions): Label[] {
  const labels: Label[] = [];
  let n = 0;
  const next = () => `q${String(++n).padStart(5, '0')}`;
  const who = annotator ?? ((_family: string, index: number) => `r0${3 + (index % 5)}`);
  for (const family of songNumbers(songs)) {
    for (const [category, count] of Object.entries(perSong) as [Category, number][]) {
      for (let i = 0; i < count; i++) {
        const id = next();
        labels.push(label(id, category, family, { annotator: who(family, n) }));
      }
    }
  }
  for (let i = 0; i < negatives; i++) {
    const id = next();
    labels.push(label(id, 'negative', '', { annotator: who(`neg-${id}`, n) }));
  }
  return labels;
}

/** Comfortably above every C17 minimum: 60 song families, 6 tanglish, 5 typo, 2 exact each, and 260 negatives. */
export const ample = () => dataset({ songs: 60, perSong: { tanglish: 6, typo: 5, exact: 2, literary: 1 }, negatives: 260 });

/** Writes a C16 edition with one synthetic line per song. */
export async function writeEdition(dir: string, songs: readonly string[]): Promise<string> {
  await mkdir(join(dir, 'songs'), { recursive: true });
  const entries = [];
  for (const song_number of songs) {
    const file = `songs/${song_number}.json`;
    const text = `synthetic line of ${song_number}`;
    await writeFile(join(dir, file), JSON.stringify({
      raw_text: text,
      lines: [{ line_no: 1, stanza_no: null, kind: 'lyric', text, synthetic: true }],
    }));
    entries.push({ song_number, title: song_number, temple: null, work_id: null, source_ref: `synthetic:${song_number}`, file });
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({
    code: 'synthetic-edition',
    revision: '2026-12-14',
    source_url: 'https://example.invalid/synthetic',
    licence_terms: 'test fixture; synthetic lines',
    songs: entries,
  }));
  return dir;
}

export const jsonl = (labels: readonly unknown[]) => labels.map(row => JSON.stringify(row)).join('\n') + '\n';
