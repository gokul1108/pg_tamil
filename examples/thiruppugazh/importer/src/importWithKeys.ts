import { RULES_VERSION } from '@pg-tamil/wasm';
import { safeId, withTransaction, type Pool } from '@pg-tamil/lib/db/client';
import { ensureRulesVersion } from '@pg-tamil/lib/db/rules';
import { rebuildTermStats } from '@pg-tamil/lib/db/stats';
import { prepareSong, writeDerived } from '@pg-tamil/lib/db/write';
import { parseManifest, writeSource, type ImportReport } from './import.ts';

export async function importEditionWithKeys(pool: Pool, dir: string): Promise<ImportReport> {
  const manifest = await parseManifest(dir);
  const prepared = manifest.songs.map(song => prepareSong(song.lines));
  const report = await withTransaction(pool, async c => {
    await ensureRulesVersion(c);
    const source = await writeSource(c, manifest);
    safeId(source.editionId);
    for (const [index, song] of manifest.songs.entries()) {
      const { rows } = await c.query<{ id: string; revision: number }>(
        'SELECT id, revision FROM songs WHERE edition_id=$1 AND song_number=$2 FOR UPDATE',
        [source.editionId, song.song_number],
      );
      const locked = rows[0];
      if (!locked) throw new Error('RevisionConflict');
      await writeDerived(c, safeId(locked.id), prepared[index]!, locked.revision);
    }
    return source;
  });
  await rebuildTermStats(pool, RULES_VERSION, report.editionId);
  return report;
}
