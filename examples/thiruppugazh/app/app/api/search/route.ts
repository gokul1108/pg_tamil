import { isIP } from 'node:net';
import { rateLimit } from '@pg-tamil/lib/search/rateLimit';
import type { SearchResponse } from '@pg-tamil/lib/search/search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const errors = {
  QueryTooLong: [400, 'Query exceeds 200 characters.'],
  EmptyQuery: [400, 'Enter a Tamil or Latin search term.'],
  UnknownEdition: [400, 'Unknown edition.'],
  RateLimited: [429, 'Too many requests. Please try again shortly.'],
  Timeout: [504, 'Search timed out.'],
  Internal: [500, 'Search unavailable.'],
} as const;

function failure(code: keyof typeof errors): Response {
  const [status, message] = errors[code];
  return Response.json({ status: 'error', code, message }, { status });
}

// The ingress must overwrite X-Forwarded-For with the client address, or
// append it as the final hop. Never trust an arbitrary first entry in a chain.
function clientAddress(headers: Headers): string {
  const ip = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  switch (isIP(ip)) {
    case 4: return ip;
    case 6: return ip.includes('%') ? 'unknown' : new URL(`http://[${ip}]/`).hostname;
    default: return 'unknown';
  }
}

// Include module loading in the deadline and sanitize any loader failure.
async function runSearch(q: string, edition: string, signal: AbortSignal): Promise<SearchResponse> {
  const { search } = await import('@pg-tamil/lib/search/search');
  return search(q, { edition, signal });
}

export async function GET(request: Request): Promise<Response> {
  if (request.signal.aborted) return failure('Timeout');
  if (!rateLimit(clientAddress(request.headers))) return failure('RateLimited');
  const params = new URL(request.url).searchParams;
  const q = params.get('q') ?? '';
  const edition = params.get('edition') ?? '';
  // C1 trims Unicode White_Space, which differs from JavaScript trim().
  if ([...q.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')].length > 200) {
    return failure('QueryTooLong');
  }

  const deadline = performance.now() + 3000;
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, request.signal]);
  const timer = setTimeout(() => controller.abort(), 3000);
  // Race the entire operation, including time queued for a pool connection.
  // The reader's statement_timeout independently bounds executing SQL.
  const aborted = Promise.withResolvers<never>();
  const stop = () => aborted.reject(signal.reason);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const result = await Promise.race([runSearch(q, edition, signal), aborted.promise]);
    // A synchronous WASM call can finish before the timer callback gets a turn.
    if (performance.now() >= deadline) return failure('Timeout');
    return Response.json(result);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
    if (signal.aborted || code === '57014') return failure('Timeout');
    if (code === 'UnknownEdition' || code === 'QueryTooLong' || code === 'EmptyQuery') return failure(code);
    return failure('Internal');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
