import { expect, test } from 'vitest';
import { importEditionWithKeys } from '../../../importer/src/importWithKeys.ts';
import { planQuery } from '../../core.ts';
import { fetchCandidates } from '../../search/candidates.ts';
import { analysisValue } from '../write.ts';
import { loadTermStats } from '../stats.ts';
import { openDatabase, sample } from './database.ts';
import { proposeAlias, rebuildAliasSearch, setAliasState } from '../aliases.ts';

test('Branch E only finds approved aliases for unchanged text', async () => {
  const db = await openDatabase();
  const { pool } = db;
  try {
    const { editionId } = await importEditionWithKeys(pool, sample);
    const lineId = Number((await pool.query(`SELECT l.id FROM song_lines l JOIN songs s ON l.song_id=s.id
      WHERE s.song_number='6' AND l.line_no=1`)).rows[0].id);
    const input = { lineId, spanStartByte: 0, spanEndByte: 33, aliasText: 'முத்தை தரு', provenance: 'test' };
    for (const [start, end] of [[1, 33], [0, 32], [0, 999], [3, 3]] as const) {
      await expect(proposeAlias(pool, { ...input, spanStartByte: start, spanEndByte: end })).rejects.toThrow();
    }
    for (const aliasText of ['!!!', '123']) {
      await expect(proposeAlias(pool, { ...input, aliasText })).rejects.toThrow();
    }
    const id = await proposeAlias(pool, input);
    const plan = analysisValue(planQuery(input.aliasText, 1, await loadTermStats(pool, 1, editionId)));
    const hits = async () => (await fetchCandidates(pool, plan, 1, editionId)).filter(c => c.branch === 'e');
    expect(await hits()).toHaveLength(0);
    await setAliasState(pool, id, 'approved');
    expect(await hits()).toHaveLength(1);
    await setAliasState(pool, id, 'disabled');
    expect(await hits()).toHaveLength(0);
    await setAliasState(pool, id, 'approved');
    await pool.query('DELETE FROM alias_search');
    await rebuildAliasSearch(pool, 1);
    expect(await hits()).toHaveLength(1);
    await pool.query("UPDATE song_lines SET original_text=original_text || '!' WHERE id=$1", [lineId]);
    expect(await hits()).toHaveLength(0);
  } finally { await db.close(); }
}, 30000);
