// pnpm locale-gate: runs the locale gate (plan §4) against DATABASE_URL and prints the JSON.
// Exits 0 when the gate passes, 1 when it fails, 2 when it cannot run. The URL is read from the
// environment only (never from argv) and is never printed.
import { localeGate, withClient } from './db.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write('locale-gate: DATABASE_URL is not set\n');
  process.exit(2);
}

try {
  const result = await withClient(url, localeGate);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.pass ? 0 : 1;
} catch (err) {
  const code = (err as { code?: unknown }).code;
  const hint = code === '42883' ? ': show_trgm is missing, apply the migrations (pg_trgm) first' : '';
  process.stderr.write(`locale-gate: could not run the gate${typeof code === 'string' ? ` (${code})` : ''}${hint}\n`);
  process.exitCode = 2;
}
