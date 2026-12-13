import { serverUrl } from '@pg-tamil/sql/db';
import pg from 'pg';
import { ImportError, importEdition } from './import.ts';

async function main(dir: string) {
  const pool = new pg.Pool({ connectionString: serverUrl() });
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
} else {
  try {
    await main(dir);
  } catch (error) {
    // Connection and driver errors may contain credentials.
    console.error(error instanceof ImportError ? error.code : 'Edition import failed');
    process.exitCode = 1;
  }
}
