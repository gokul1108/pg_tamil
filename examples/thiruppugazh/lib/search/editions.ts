import { getPool, safeId } from '../db/client.ts';

const editions = new Map<string, Promise<number>>();

function unknownEdition() {
  return Object.assign(new Error('UnknownEdition'), { code: 'UnknownEdition' });
}

/** Only explicitly configured (code, revision) pairs can be searched.
 * Cache successful immutable resolutions and let failed lookups retry. */
export async function resolveEdition(code: string): Promise<number> {
  const revisions: unknown = JSON.parse(process.env.EDITION_REVISIONS || '{}');
  if (!revisions || typeof revisions !== 'object' || Array.isArray(revisions) || !Object.hasOwn(revisions, code)) {
    throw unknownEdition();
  }
  const revision = (revisions as Record<string, unknown>)[code];
  if (typeof revision !== 'string' || !revision) throw unknownEdition();
  const key = JSON.stringify([code, revision]);
  const cached = editions.get(key);
  if (cached) return cached;
  const lookup = getPool('reader').query<{ id: string }>(
    'SELECT id FROM editions WHERE code=$1 AND revision=$2', [code, revision],
  ).then(({ rows }) => {
    if (!rows[0]) throw unknownEdition();
    return safeId(rows[0].id);
  });
  editions.set(key, lookup);
  try {
    return await lookup;
  } catch (err) {
    if (editions.get(key) === lookup) editions.delete(key);
    throw err;
  }
}
