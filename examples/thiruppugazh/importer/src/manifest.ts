import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { z } from 'zod';

type ImportErrorCode =
  | 'EditionChecksumMismatch'
  | 'LineNumberGap'
  | 'DuplicateSongNumber'
  | 'InvalidLineKind';

export class ImportError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, context: string) {
    super(`${code}: ${context}`);
    this.name = 'ImportError';
    this.code = code;
  }
}

const songEntry = z.object({
  song_number: z.string().min(1),
  title: z.string(),
  temple: z.string().nullish(),
  work_id: z.string().nullish(),
  source_ref: z.string(),
  file: z.string().min(1),
});

const manifestSchema = z.object({
  code: z.string().min(1),
  revision: z.string().min(1),
  source_url: z.url(),
  licence_terms: z.string(),
  songs: z.array(songEntry),
});

const songSchema = z.object({
  raw_text: z.string().refine((text) => Buffer.byteLength(text) <= 65_536, 'Song exceeds 65536 bytes'),
  lines: z.array(z.object({
    line_no: z.int(),
    stanza_no: z.int32().nullable(),
    kind: z.enum(['lyric', 'heading', 'chandam', 'refrain']),
    text: z.string().refine((text) => Buffer.byteLength(text) <= 4_096, 'Line exceeds 4096 bytes'),
    synthetic: z.boolean(),
  })),
});

type Song = z.infer<typeof songEntry> & z.infer<typeof songSchema>;
export type EditionManifest = Omit<z.infer<typeof manifestSchema>, 'songs'> & {
  manifest_sha256: string;
  songs: Song[];
};

async function readSong(root: string, entry: z.infer<typeof songEntry>): Promise<Song> {
  const path = await realpath(join(root, entry.file));
  const local = relative(root, path);
  if (isAbsolute(entry.file) || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) {
    throw new Error('Song file must be inside the edition directory');
  }
  const song = songSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
  if (!song.success) {
    for (const issue of song.error.issues) {
      if (issue.path.at(-1) === 'kind') throw new ImportError('InvalidLineKind', entry.file);
      if (issue.path.at(-1) === 'line_no') throw new ImportError('LineNumberGap', entry.file);
    }
    throw song.error;
  }
  for (const [i, line] of song.data.lines.entries()) {
    if (line.line_no !== i + 1) {
      throw new ImportError('LineNumberGap', `${entry.file} expected line ${i + 1}`);
    }
  }
  return { ...entry, ...song.data };
}

/** Resolve C16's song files once. Only the original manifest bytes determine edition identity. */
export async function parseManifest(dir: string): Promise<EditionManifest> {
  const root = await realpath(dir);
  const bytes = await readFile(join(root, 'manifest.json'));
  const manifest = manifestSchema.parse(JSON.parse(bytes.toString('utf8')));
  const numbers = new Set<string>();
  const songs: Song[] = [];
  for (const entry of manifest.songs) {
    if (numbers.has(entry.song_number)) throw new ImportError('DuplicateSongNumber', entry.song_number);
    numbers.add(entry.song_number);
    songs.push(await readSong(root, entry));
  }
  return { ...manifest, manifest_sha256: createHash('sha256').update(bytes).digest('hex'), songs };
}
