import { createHash, timingSafeEqual } from 'node:crypto';

export function authorized(request: Request) {
  const expected = process.env.ADMIN_TOKEN;
  const supplied = request.headers.get('x-admin-token');
  if (!expected || !supplied) return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(expected), digest(supplied));
}
