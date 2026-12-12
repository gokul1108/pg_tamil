import pg from 'pg';
import { migrate, testDatabase } from '../../scripts/db.ts';

export interface MigratedDb {
  url: string;
  client: pg.Client;
  close(): Promise<void>;
}

/** A throwaway database for one test file, connected as the owner. Migrated unless `migrated` is false. */
export async function openTestDb(migrated = true): Promise<MigratedDb> {
  const db = await testDatabase();
  const client = new pg.Client({ connectionString: db.url });
  await client.connect();
  if (migrated) await migrate(client);
  return {
    url: db.url,
    client,
    async close() {
      await client.end();
      await db.drop();
    },
  };
}

export interface Seed {
  editionId: string;
  songId: string;
  lineId: string;
}

/** One edition, one active rules version, one song with one lyric line. */
export async function seed(c: pg.ClientBase): Promise<Seed> {
  const e = await c.query<{ id: string }>(
    `INSERT INTO editions (code, revision, source_url, licence_terms, manifest_sha256)
     VALUES ('sample', 'r1', 'https://example.invalid/sample', 'test', repeat('0', 64)) RETURNING id`,
  );
  const editionId = e.rows[0]!.id;
  await c.query(
    `INSERT INTO rules_versions (version, profile, bundle_sha256, status, activated_at)
     VALUES (1, 'literature', repeat('0', 64), 'active', now())`,
  );
  const s = await c.query<{ id: string }>(
    `INSERT INTO songs (edition_id, song_number, title, source_ref, raw_import_text)
     VALUES ($1, '6', 'முத்தைத்தரு', 'sample:6', 'முத்தைத்தரு பத்தித் திருநகை') RETURNING id`,
    [editionId],
  );
  const songId = s.rows[0]!.id;
  const l = await c.query<{ id: string }>(
    `INSERT INTO song_lines (song_id, line_no, original_text) VALUES ($1, 1, 'முத்தைத்தரு பத்தித் திருநகை') RETURNING id`,
    [songId],
  );
  return { editionId, songId, lineId: l.rows[0]!.id };
}
