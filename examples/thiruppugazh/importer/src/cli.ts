import pg from 'pg';
import { ImportError, importEdition } from './import.ts';

async function main(dir: string, url: string) {
  const pool = new pg.Pool({ connectionString: url });
  try {
    const client = await pool.connect();
    try {
      console.log(JSON.stringify(await importEdition(client, dir)));
    } finally {
      client.release();
    }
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
    await main(dir, (process.env.DATABASE_URL_WRITER || process.env.DATABASE_URL)!);
  } catch (error) {
    // Connection and driver errors may contain credentials.
    console.error(error instanceof ImportError ? error.code : 'Edition import failed');
    process.exitCode = 1;
  }
}
