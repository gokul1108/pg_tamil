// Prepares the example database: migrations, login passwords for the two
// application roles, the extension and the five-song sample. Safe to repeat.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { importEditionWithKeys } from '@pg-tamil/importer/with-keys';
import { parseManifest } from '@pg-tamil/importer/source';
import { getPool } from '@pg-tamil/lib/db/client';
import { migrate, withClient } from '@pg-tamil/sql/db';

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};

const sample = await parseManifest(fileURLToPath(new URL('../../fixtures/editions/sample', import.meta.url)));
const imported = await withClient(env('DATABASE_URL_OWNER'), async c => {
  await migrate(c);
  await c.query('CREATE EXTENSION IF NOT EXISTS pg_tamil');
  for (const [role, password] of [['tamil_reader', env('READER_PASSWORD')], ['tamil_writer', env('WRITER_PASSWORD')]] as const) {
    await c.query(`ALTER ROLE ${role} LOGIN PASSWORD ${pg.escapeLiteral(password)}`);
  }
  return (await c.query('SELECT 1 FROM editions WHERE code = $1 AND revision = $2', [sample.code, sample.revision])).rowCount;
});
if (!imported) {
  const writer = getPool('writer');
  try { await importEditionWithKeys(writer, sample); } finally { await writer.end(); }
}
console.log(`Ready: edition ${sample.code}, revision ${sample.revision}.`);
