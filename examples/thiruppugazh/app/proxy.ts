import { authorized } from './adminAuth';

export function proxy(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 401 });
}

export const config = { matcher: ['/admin/:path*'] };
