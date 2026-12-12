import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrate } from '../../scripts/db.ts';
import { openTestDb, seed, type MigratedDb, type Seed } from './fixtures.ts';

let db: MigratedDb;
let ids: Seed;

beforeAll(async () => {
  db = await openTestDb(true);
});
afterAll(async () => {
  await db?.close();
});

describe('migrations', () => {
  test('migrations apply twice without error', async () => {
    const fresh = await openTestDb(false);
    try {
      const c = fresh.client;
      expect(await migrate(c)).toHaveLength(3);
      expect(await migrate(c)).toHaveLength(0);
    } finally {
      await fresh.close();
    }
  });

  test('applied files are recorded in schema_migrations in order', async () => {
    const { rows } = await db.client.query<{ name: string }>(
      'SELECT name FROM schema_migrations ORDER BY name',
    );
    expect(rows.map((r) => r.name)).toEqual([
      '0001_init.sql',
      '0002_stats_feedback.sql',
      '0003_roles.sql',
    ]);
  });

  test('only the three allowed extensions are installed', async () => {
    const { rows } = await db.client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY extname",
    );
    expect(rows.map((r) => r.extname)).toEqual(['btree_gin', 'btree_gist', 'pg_trgm']);
  });
});

describe('constraints', () => {
  beforeAll(async () => {
    ids = await seed(db.client);
  });

  test('line_no must be positive', async () => {
    await expect(
      db.client.query('INSERT INTO song_lines (song_id, line_no, original_text) VALUES ($1, 0, $2)', [
        ids.songId,
        'வா',
      ]),
    ).rejects.toThrow(/song_lines_line_no_check/);
  });

  test('only one active rules version per profile', async () => {
    await expect(
      db.client.query(
        `INSERT INTO rules_versions (version, profile, bundle_sha256, status)
         VALUES (2, 'literature', repeat('1', 64), 'active')`,
      ),
    ).rejects.toThrow(/rules_one_active/);
  });

  test('a second rules version may backfill beside the active one', async () => {
    await db.client.query('BEGIN');
    try {
      await db.client.query(
        `INSERT INTO rules_versions (version, profile, bundle_sha256, status)
         VALUES (2, 'literature', repeat('1', 64), 'backfilling')`,
      );
    } finally {
      await db.client.query('ROLLBACK');
    }
  });

  test('invalid line_kind rejected', async () => {
    await expect(
      db.client.query(
        `INSERT INTO song_lines (song_id, line_no, line_kind, original_text) VALUES ($1, 2, 'commentary', 'x')`,
        [ids.songId],
      ),
    ).rejects.toThrow(/song_lines_line_kind_check/);
  });

  test('alias span must be non-empty', async () => {
    await expect(
      db.client.query(
        `INSERT INTO line_aliases (line_id, line_sha256, span_start_byte, span_end_byte, alias_text, provenance, review_state)
         VALUES ($1, repeat('0', 64), 6, 6, 'muthai', 'test', 'proposed')`,
        [ids.lineId],
      ),
    ).rejects.toThrow(/line_aliases_check/);
  });

  test('term over 512 bytes rejected', async () => {
    const insert = (term: string) =>
      db.client.query(
        `INSERT INTO term_stats (rules_version, edition_id, term, term_skeleton, song_count)
         VALUES (1, $1, $2, 'x', 1)`,
        [ids.editionId, term],
      );
    // 170 Tamil letters × 3 bytes = 510 bytes: allowed. 171 × 3 = 513 bytes: rejected.
    await insert('த'.repeat(170));
    await expect(insert('த'.repeat(171))).rejects.toThrow(/term_stats_term_check/);
  });

  test('feedback verdict and query length are checked', async () => {
    await expect(
      db.client.query(
        `INSERT INTO search_feedback (query, rules_version, verdict) VALUES ('muthai', 1, 'maybe')`,
      ),
    ).rejects.toThrow(/search_feedback_verdict_check/);
    await expect(
      db.client.query(`INSERT INTO search_feedback (query, rules_version, verdict) VALUES ($1, 1, 'wrong')`, [
        'அ'.repeat(201),
      ]),
    ).rejects.toThrow(/search_feedback_query_check/);
  });
});

describe('sources', () => {
  // 0001 must stay the plan §4 DDL verbatim; 0002 and 0003 must stay the C14 blocks verbatim.
  const root = new URL('../../', import.meta.url);
  const sqlBlocks = (md: string, heading: string): string[] => {
    const section = md.slice(md.indexOf(heading));
    return [...section.matchAll(/^```sql\n([\s\S]*?)^```$/gm)].map((m) => m[1]!);
  };
  const body = (file: string) =>
    readFileSync(new URL(`sql/migrations/${file}`, root), 'utf8').replace(/^(--[^\n]*\n)*\n/, '');

  test('0001_init.sql is the plan §4 starting schema verbatim', () => {
    const plan = readFileSync(new URL('pg_tamil-architecture-plan.md', root), 'utf8');
    expect(body('0001_init.sql')).toBe(sqlBlocks(plan, '### Starting schema')[0]);
  });

  test('0002 and 0003 are the C14 blocks verbatim', () => {
    const contracts = readFileSync(new URL('specs/contracts.md', root), 'utf8');
    const [stats, roles] = sqlBlocks(contracts, '## C14.');
    expect(body('0002_stats_feedback.sql')).toBe(stats);
    expect(body('0003_roles.sql')).toBe(roles);
  });
});
