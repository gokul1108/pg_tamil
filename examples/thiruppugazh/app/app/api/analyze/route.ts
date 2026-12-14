// GET /api/analyze?q=: the C3 letters of the C2-normalized query, from the WASM core.

import type * as Core from '@pg-tamil/wasm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RULES_VERSION = 1;

// Node loads the core at runtime, outside the bundle: its wasm-pack loader reads
// pg_tamil_wasm_bg.wasm from `${__dirname}`, which bundling would rewrite.
// next.config.ts traces the package files, .wasm included, into the build output.
let core: Promise<typeof Core> | undefined;
function loadCore(): Promise<typeof Core> {
  core ??= import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '@pg-tamil/wasm');
  return core;
}

export async function GET(request: Request): Promise<Response> {
  const { letters, normalize } = await loadCore();
  const q = new URL(request.url).searchParams.get('q') ?? '';
  const normalized = normalize(q, RULES_VERSION);
  if (!normalized.ok) return Response.json({ status: 'error', error: normalized.error }, { status: 400 });
  const result = letters(normalized.value);
  if (!result.ok) return Response.json({ status: 'error', error: result.error }, { status: 400 });
  return Response.json({ status: 'ok', letters: result.value });
}
