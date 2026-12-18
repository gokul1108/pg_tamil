import { rateLimit } from '@pg-tamil/lib/search/rateLimit';
import { clientAddress } from '../clientAddress.ts';
import { getPool } from '@pg-tamil/lib/db/client';
import { RULES_VERSION } from '@pg-tamil/lib/core';

export const runtime = 'nodejs';

function validText(value: unknown, limit: number): value is string {
  if (typeof value !== 'string' || value.includes('\0') || !value.isWellFormed()) return false;
  let length = 0;
  for (const _ of value) if (++length > limit) return false;
  return true;
}

export async function POST(request: Request) {
  if (!rateLimit('feedback/' + clientAddress(request.headers))) return new Response(null, { status: 429 });
  const bad = () => new Response(null, { status: 400 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return bad();
  // Bound chunked requests too. Allow escaped surrogate pairs for all 1,200 scalars.
  const reader = request.body?.getReader();
  if (!reader) return bad();
  const bytes = new Uint8Array(16 * 1024);
  let size = 0;
  let body;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      bytes.set(value, size);
      size += value.length;
    }
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
  } catch { return bad(); }
  if (!body) return bad();
  const { query, line_id, verdict, note } = body;
  if (!validText(query, 200) || !query.trim() ||
      !(line_id === null && verdict === 'missing' || Number.isSafeInteger(line_id) && line_id > 0) ||
      !['correct', 'wrong', 'missing'].includes(verdict) ||
      (note != null && !validText(note, 1000))) return bad();
  try {
    await getPool('reader').query(
      'INSERT INTO search_feedback (query, rules_version, line_id, verdict, note) VALUES ($1,$2,$3,$4,$5)',
      [query, RULES_VERSION, line_id, verdict, note]);
    return new Response(null, { status: 204 });
  } catch (error) {
    if ((error as { code?: string }).code === '23503') return bad();
    return new Response(null, { status: 500 });
  }
}
