import { createHash } from 'node:crypto';
import { lineKeys, RULES_VERSION } from '../core.ts';
import { safeId, withTransaction, type Pool, type PoolClient } from './client.ts';

interface Proposal {
  lineId: number;
  spanStartByte: number;
  spanEndByte: number;
  aliasText: string;
  provenance: string;
}
export class InvalidAlias extends Error {}

export async function proposeAlias(pool: Pool, input: Proposal) {
  const { lineId, spanStartByte: start, spanEndByte: end, aliasText, provenance } = input;
  if (!Number.isSafeInteger(lineId) || lineId < 1 || !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) || start < 0 || end <= start ||
      typeof aliasText !== 'string' || !aliasText.trim() || typeof provenance !== 'string' ||
      !provenance.trim()) throw new InvalidAlias();
  aliasKeys(aliasText, RULES_VERSION);
  return withTransaction(pool, async c => {
    const { rows } = await c.query<{original_text: string}>(
      "SELECT original_text FROM song_lines WHERE id=$1 AND line_kind='lyric' FOR SHARE", [lineId]);
    if (!rows[0]) throw new InvalidAlias();
    const bytes = Buffer.from(rows[0].original_text);
    const boundary = (i: number) => i === bytes.length || (bytes[i]! & 0xc0) !== 0x80;
    if (end > bytes.length || !boundary(start) || !boundary(end)) throw new InvalidAlias();
    const hash = createHash('sha256').update(bytes).digest('hex');
    const result = await c.query(`INSERT INTO line_aliases
      (line_id, line_sha256, span_start_byte, span_end_byte, alias_text, provenance, review_state)
      VALUES ($1,$2,$3,$4,$5,$6,'proposed') RETURNING id`, [lineId, hash, start, end, aliasText, provenance]);
    return safeId(result.rows[0]!.id);
  });
}

function aliasKeys(text: string, version: number) {
  const result = lineKeys(text, version);
  if (!result.ok || !(result.value.compact_ascii || result.value.roman_skeleton)) throw new InvalidAlias();
  return result.value;
}

async function indexAlias(c: PoolClient, id: number, text: string, version: number) {
  const keys = aliasKeys(text, version);
  await c.query(`INSERT INTO alias_search (alias_id, rules_version, compact_ascii, roman_skeleton)
    VALUES ($1,$2,$3,$4) ON CONFLICT (alias_id, rules_version) DO UPDATE SET
    compact_ascii=excluded.compact_ascii, roman_skeleton=excluded.roman_skeleton`,
    [id, version, keys.compact_ascii, keys.roman_skeleton]);
}

export async function setAliasState(pool: Pool, id: number, state: 'approved' | 'disabled') {
  if (!Number.isSafeInteger(id) || !['approved', 'disabled'].includes(state)) throw new InvalidAlias();
  await withTransaction(pool, async c => {
    const { rows } = await c.query(`UPDATE line_aliases a SET review_state=$2 FROM song_lines l
      WHERE a.id=$1 AND l.id=a.line_id AND ($2='disabled' OR
        a.line_sha256=encode(sha256(convert_to(l.original_text,'UTF8')), 'hex'))
      RETURNING a.alias_text`, [id, state]);
    if (!rows[0]) throw new InvalidAlias();
    if (state === 'approved') await indexAlias(c, id, rows[0].alias_text, RULES_VERSION);
    else await c.query('DELETE FROM alias_search WHERE alias_id=$1', [id]);
  });
}

export async function rebuildAliasSearch(pool: Pool, version: number) {
  if (version !== RULES_VERSION) throw new InvalidAlias();
  await withTransaction(pool, async c => {
    await c.query('LOCK TABLE line_aliases IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await c.query("SELECT id, alias_text FROM line_aliases WHERE review_state='approved'");
    await c.query('DELETE FROM alias_search WHERE rules_version=$1', [version]);
    for (const row of rows) await indexAlias(c, safeId(row.id), row.alias_text, version);
  });
}
