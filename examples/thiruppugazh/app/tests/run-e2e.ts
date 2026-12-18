// Start Playwright only after a disposable database has been migrated and
// loaded. Its Next.js webServer inherits the reader settings at process start.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { importEditionWithKeys } from '@pg-tamil/importer/with-keys';
import { getPool } from '@pg-tamil/lib/db/client';
import { migrate, testDatabase, withClient } from '@pg-tamil/sql/db';

const db = await testDatabase();
try {
  await withClient(db.url, migrate);
  const url = new URL(db.url);
  url.searchParams.set('options', '-c role=tamil_writer');
  process.env.DATABASE_DRIVER = 'pg';
  process.env.DATABASE_URL_WRITER = url.href;
  const writer = getPool('writer');
  try {
    const sample = fileURLToPath(new URL('../../../../fixtures/editions/sample', import.meta.url));
    await importEditionWithKeys(writer, sample);
  } finally {
    await writer.end();
  }
  process.env.ADMIN_TOKEN = crypto.randomUUID();
  url.searchParams.set('options', '-c role=tamil_reader -c statement_timeout=2000');
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
  const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: {
      ...process.env, DATABASE_URL_READER: url.href,
      EDITION_REVISIONS: JSON.stringify({ 'pilot-edition': '2026-12-01' }),
    },
  });
  process.exitCode = await new Promise<number>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', code => resolve(code ?? 1));
  });
} finally {
  await db.drop();
}
