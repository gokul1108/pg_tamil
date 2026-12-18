import { isIP } from 'node:net';

// The ingress must overwrite X-Forwarded-For with the client address, or
// append it as the final hop. Never trust an arbitrary first entry in a chain.
export function clientAddress(headers: Headers): string {
  const ip = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  switch (isIP(ip)) {
    case 4: return ip;
    case 6: return ip.includes('%') ? 'unknown' : new URL(`http://[${ip}]/`).hostname;
    default: return 'unknown';
  }
}
