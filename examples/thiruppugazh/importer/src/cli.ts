import { getPool } from '@pg-tamil/lib/db/client';
import { ImportError } from './import.ts';
import { importEditionWithKeys } from './importWithKeys.ts';

async function main(dir: string) {
  const pool = getPool('writer');
  try {
    console.log(JSON.stringify(await importEditionWithKeys(pool, dir)));
  } finally {
    await pool.end();
  }
}

const dir = process.argv[2];
if (!dir || process.argv.length !== 3) {
  console.error('Usage: node src/cli.ts <edition-dir>');
  process.exitCode = 1;
} else if (!(process.env.DATABASE_URL_WRITER || process.env.DATABASE_URL)) {
  // Read from the environment only, never from argv; the URL is never printed.
  console.error('Set DATABASE_URL_WRITER (or DATABASE_URL) to the writer connection string');
  process.exitCode = 2;
} else {
  try {
    // Keep the local CLI's DATABASE_URL fallback out of application pools.
    if (!process.env.DATABASE_URL_WRITER) process.env.DATABASE_URL_WRITER = process.env.DATABASE_URL!;
    await main(dir);
  } catch (error) {
    // Connection and driver errors may contain credentials.
    console.error(error instanceof ImportError ? error.code : 'Edition import failed');
    process.exitCode = 1;
  }
}
