import type pg from 'pg';
import type { PoolClient } from '@pg-tamil/lib/db/client';
import { ImportError, parseManifest, type EditionManifest } from './manifest.ts';

export { ImportError, parseManifest, type EditionManifest };

export interface ImportReport {
  editionId: number;
  songs: number;
  lines: number;
  status: 'imported' | 'unchanged';
}

async function existingEdition(client: PoolClient, manifest: EditionManifest): Promise<ImportReport> {
  const { rows } = await client.query<{ id: string; manifest_sha256: string; songs: number; lines: number }>(
    `SELECT e.id, e.manifest_sha256, count(DISTINCT s.id)::int AS songs, count(l.id)::int AS lines
     FROM editions e
     LEFT JOIN songs s ON s.edition_id = e.id
     LEFT JOIN song_lines l ON l.song_id = s.id
     WHERE e.code = $1 AND e.revision = $2 GROUP BY e.id`,
    [manifest.code, manifest.revision],
  );
  const edition = rows[0]!;
  if (edition.manifest_sha256 !== manifest.manifest_sha256) {
    throw new ImportError('EditionChecksumMismatch', `${manifest.code} revision ${manifest.revision}`);
  }
  return { editionId: Number(edition.id), songs: edition.songs, lines: edition.lines, status: 'unchanged' };
}

async function insertSongs(client: PoolClient, editionId: string, manifest: EditionManifest): Promise<ImportReport> {
  let lines = 0;
  for (const song of manifest.songs) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO songs (edition_id, song_number, work_id, title, temple, source_ref, raw_import_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [editionId, song.song_number, song.work_id, song.title, song.temple, song.source_ref, song.raw_text],
    );
    await client.query(
      `INSERT INTO song_lines (song_id, line_no, stanza_no, line_kind, original_text)
       SELECT $1, line_no, stanza_no, kind, text
       FROM jsonb_to_recordset($2::jsonb) AS l(line_no int, stanza_no int, kind text, text text)`,
      [rows[0]!.id, JSON.stringify(song.lines)],
    );
    lines += song.lines.length;
  }
  return { editionId: Number(editionId), songs: manifest.songs.length, lines, status: 'imported' };
}

/** Insert or validate source rows inside the caller's transaction. */
export async function writeSource(client: PoolClient, manifest: EditionManifest): Promise<ImportReport> {
  // Let the unique constraint serialize concurrent imports without UPDATE privileges on editions.
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO editions (code, revision, source_url, licence_terms, manifest_sha256)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT (code, revision) DO NOTHING RETURNING id`,
    [manifest.code, manifest.revision, manifest.source_url, manifest.licence_terms, manifest.manifest_sha256],
  );
  return rows[0]
    ? insertSongs(client, rows[0].id, manifest)
    : existingEdition(client, manifest);
}

/** Write source rows only. The caller supplies a checked-out client outside a transaction. */
export async function importEdition(client: pg.PoolClient, dir: string): Promise<ImportReport> {
  return importSnapshot(client, await parseManifest(dir));
}

/** Import the exact parsed source that a caller has already validated. */
export async function importSnapshot(client: pg.PoolClient, manifest: EditionManifest): Promise<ImportReport> {
  await client.query('BEGIN');
  try {
    const report = await writeSource(client, manifest);
    await client.query('COMMIT');
    return report;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The connection may be gone; keep the original error.
    }
    throw error;
  }
}
