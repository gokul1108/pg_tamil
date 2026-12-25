import { isDeepStrictEqual } from 'node:util';
import { RULES_VERSION } from '../core.ts';
import { safeId, withTransaction, type Pool, type PoolClient } from './client.ts';
import { invalidateTermStats, writeTermStats } from './stats.ts';
import { prepareSong, writeDerived, type SongLine } from './write.ts';

interface Snapshot {
  revision: number;
  edition_id: string;
  lines: (SongLine & { id: string })[];
}

/** One snapshot of the revision and every line, including non-lyric siblings.
 * Cast bigint identifiers to text before PostgreSQL builds the JSON. */
export async function readSong(c: Pool | PoolClient, songId: number): Promise<Snapshot | undefined> {
  const { rows } = await c.query<Snapshot>(
    `SELECT s.revision, s.edition_id, coalesce((
       SELECT jsonb_agg(jsonb_build_object('id', l.id::text, 'line_no', l.line_no,
                          'kind', l.line_kind, 'text', l.original_text) ORDER BY l.line_no)
       FROM song_lines l WHERE l.song_id=s.id
     ), '[]'::jsonb) AS lines FROM songs s WHERE s.id=$1`,
    [songId],
  );
  return rows[0];
}

export async function editLine(
  pool: Pool, lineId: number, newText: string, expectedRevision: number,
  hooks?: { onLocked?: () => Promise<void> },
): Promise<{ revision: number }> {
  const { rows } = await pool.query<{ song_id: string }>(
    'SELECT song_id FROM song_lines WHERE id=$1', [safeId(lineId)]);
  if (!rows[0]) throw new Error('RevisionConflict');
  const songId = safeId(rows[0].song_id);
  const before = await readSong(pool, songId);
  if (!before || !before.lines.some(l => l.id === String(lineId))) throw new Error('RevisionConflict');
  const editionId = safeId(before.edition_id);
  if (Buffer.byteLength(newText) > 4096) throw new Error('InputTooLarge');
  const prepared = prepareSong(before.lines.map(l => l.id === String(lineId) ? { ...l, text: newText } : l));

  const revision = await withTransaction(pool, async c => {
    const locked = await c.query<{ revision: number }>('SELECT revision FROM songs WHERE id=$1 FOR UPDATE', [songId]);
    await hooks?.onLocked?.();
    if (locked.rows[0]?.revision !== expectedRevision || !isDeepStrictEqual(before, await readSong(c, songId))) {
      throw new Error('RevisionConflict');
    }
    const updated = await c.query('UPDATE song_lines SET original_text=$1 WHERE id=$2 AND song_id=$3',
      [newText, lineId, songId]);
    if (updated.rowCount !== 1) throw new Error('RevisionConflict');
    const next = expectedRevision + 1;
    await c.query('UPDATE songs SET revision=$1 WHERE id=$2', [next, songId]);
    await writeDerived(c, songId, prepared, next);
    await writeTermStats(c, RULES_VERSION, editionId);
    return next;
  });
  invalidateTermStats(editionId);
  return { revision };
}
