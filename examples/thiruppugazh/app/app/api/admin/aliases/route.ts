import { authorized } from '../../../../adminAuth';
import { getPool } from '@pg-tamil/lib/db/client';
import { InvalidAlias, proposeAlias, setAliasState } from '@pg-tamil/lib/db/aliases';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 401 });
  const { rows } = await getPool('writer').query(`
    SELECT a.id, a.line_id, a.alias_text, a.provenance, a.span_start_byte, a.span_end_byte,
           a.review_state, l.original_text, s.song_number, l.line_no, e.code, e.revision,
           a.line_sha256=encode(sha256(convert_to(l.original_text,'UTF8')), 'hex') AS fresh
    FROM line_aliases a JOIN song_lines l ON l.id=a.line_id JOIN songs s ON s.id=l.song_id
    JOIN editions e ON e.id=s.edition_id ORDER BY a.id DESC`);
  return Response.json(rows, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 401 });
  const bad = () => new Response(null, { status: 400 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return bad();
  const input = await request.json().catch(() => null);
  if (!input) return bad();
  try {
    if (input.action === 'propose') {
      const id = await proposeAlias(getPool('writer'), input);
      return Response.json({ id }, { status: 201 });
    }
    if (input.action !== 'approved' && input.action !== 'disabled') return bad();
    await setAliasState(getPool('writer'), input.id, input.action);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof InvalidAlias) return bad();
    return new Response(null, { status: 500 });
  }
}
