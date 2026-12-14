// GET /api/analyze?q=: the C3 letters of the C2-normalized query, from the WASM core.

import type * as Core from '@pg-tamil/wasm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// C1: at most 200 scalars after trimming Unicode White_Space, checked before
// analysis. JS trim() is not the same set (it strips U+FEFF, keeps U+0085).
const MAX_QUERY_SCALARS = 200;
const EDGE_WHITE_SPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;

// Node loads the core at runtime, outside the bundle: its wasm-pack loader reads
// pg_tamil_wasm_bg.wasm from `${__dirname}`, which bundling would rewrite.
// next.config.ts traces the package files, .wasm included, into the build output.
// A failed load is not cached, so the next request retries it.
let core: Promise<typeof Core> | undefined;
function loadCore(): Promise<typeof Core> {
  core ??= import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '@pg-tamil/wasm').catch(
    (e: unknown) => {
      core = undefined;
      throw e;
    },
  );
  return core;
}

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams.get('q') ?? '';
  const scalars = [...q.replace(EDGE_WHITE_SPACE, '')].length;
  if (scalars > MAX_QUERY_SCALARS) {
    return Response.json({ status: 'error', error: { code: 'QueryTooLong', scalars } }, { status: 400 });
  }
  let wasm: typeof Core;
  try {
    wasm = await loadCore();
  } catch {
    return Response.json({ status: 'error', error: { code: 'Unavailable' } }, { status: 500 });
  }
  // The query is a string within the C1 cap, so an error envelope here is
  // internal (a rules-version or adapter fault), not the caller's: HTTP 500.
  const normalized = wasm.normalize(q, wasm.RULES_VERSION);
  if (!normalized.ok) return Response.json({ status: 'error', error: normalized.error }, { status: 500 });
  const result = wasm.letters(normalized.value);
  if (!result.ok) return Response.json({ status: 'error', error: result.error }, { status: 500 });
  return Response.json({ status: 'ok', letters: result.value });
}
