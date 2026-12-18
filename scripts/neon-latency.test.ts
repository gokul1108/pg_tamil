import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { importEditionWithKeys } from '@pg-tamil/importer/with-keys';
import { getPool } from '@pg-tamil/lib/db/client';
import { search } from '@pg-tamil/lib/search/search';
import { localeGate, migrate, testDatabase, withClient } from './db.ts';
import { control, measure, parseQueries, target } from './neon-latency.ts';

const env = {
  DATABASE_URL_READER: 'postgresql://tamil_reader:secret@ep-test-pooler.us-east-2.aws.neon.tech/db?sslmode=require',
  NEON_PROJECT_ID: 'test-project', NEON_API_KEY: 'test-key',
};
const config = target(env);
const endpoint = {
  id: config.endpoint, host: config.host, project_id: config.project, branch_id: 'br-test',
  region_id: 'aws-us-east-2', disabled: false, current_state: 'active', pooler_mode: 'transaction',
  autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 1, suspend_timeout_seconds: 0,
};
const branch = { id: 'br-test', default: false, protected: false };

test('rejects unsafe targets, missing credentials and invalid fixtures', async () => {
  assert.throws(() => target({ ...env, NEON_API_KEY: '' }));
  assert.throws(() => target({ ...env, DATABASE_URL_READER: env.DATABASE_URL_READER.replace('-pooler', '') }));
  assert.throws(() => parseQueries(''));
  assert.throws(() => parseQueries('{"query":"x"}'));
  for (const changes of [{ host: 'wrong' }, { suspend_timeout_seconds: -1 }, { disabled: true }]) {
    await assert.rejects(control(config, async () => ({ endpoint: { ...endpoint, ...changes }, branch })));
  }
  for (const changes of [{ default: true }, { protected: true }]) {
    await assert.rejects(control(config, async () => ({ endpoint, branch: { ...branch, ...changes } })));
  }
});

test('failed restarts and missing suspension never produce a timed sample', async () => {
  const neon = await control(config, async () => ({
    branch, endpoint, operations: [{ id: 'op' }], operation: { status: 'failed' },
  }), async () => {});
  await assert.rejects(neon.restart(), /Restart failed/);
  await assert.rejects(neon.suspend(), /Timed out/);
});

test('nearest-rank microseconds exclude setup and warmup', async () => {
  let clock = 0, index = 0;
  const advance = async () => { clock += 50000; };
  const neon = await control(config, async () => ({ branch, endpoint }));
  const results = await measure([{ query: 'x', edition: 'y' }], { ...neon, restart: advance, suspend: advance },
    async () => { clock += index++; }, advance, () => clock);
  assert.deepEqual(results.warm, { count: 200, p50_us: 100000, p95_us: 190000 });
  assert.deepEqual(results.cold_cache, { count: 20, p50_us: 210000, p95_us: 219000 });
  assert.deepEqual(results.resume, { count: 20, p50_us: 230000, p95_us: 239000 });
});

test('local rehearsal runs real search with simulated compute transitions and no report file', async () => {
  delete process.env.DATABASE_URL;
  process.env.DATABASE_DRIVER = 'pg';
  process.env.EDITION_REVISIONS = JSON.stringify({ 'pilot-edition': '2026-12-01' });
  const db = await testDatabase();
  try {
    await withClient(db.url, migrate);
    assert.equal((await withClient(db.url, localeGate)).pass, true);
    const url = new URL(db.url);
    url.searchParams.set('options', '-c role=tamil_writer');
    process.env.DATABASE_URL_WRITER = url.href;
    const writer = getPool('writer');
    try { await importEditionWithKeys(writer, 'fixtures/editions/sample'); }
    finally { await writer.end(); }
    url.searchParams.set('options', '-c role=tamil_reader');
    process.env.DATABASE_URL_READER = url.href;
    const queries = parseQueries(await readFile('fixtures/search/plan-table.jsonl', 'utf8'));
    let calls = 0, restarts = 0, resumes = 0, closed = false, pending = false, idle = false;
    const neon = await control(config, async (path, method) => {
      if (path === 'branches/br-test') return { branch };
      if (path === 'endpoints/ep-test') return { endpoint: { ...endpoint, current_state: idle ? 'idle' : 'active' } };
      if (path === 'operations/op') {
        if (pending) { pending = false; return { operation: { status: 'running' } }; }
        return { operation: { status: 'finished' } };
      }
      assert.equal(path, 'endpoints/ep-test/restart');
      assert.equal(method, 'POST');
      assert.ok(closed);
      assert.equal(calls, queries.length + 200 + restarts++);
      pending = true;
      return { operations: [{ id: 'op' }] };
    }, async ms => {
      assert.ok(closed);
      if (ms === 2000) return;
      assert.equal(ms, 301000);
      assert.equal(calls, queries.length + 220 + resumes++);
      idle = true;
    });
    const result = await measure(queries, neon, async q => {
      assert.equal(pending, false);
      closed = idle = false;
      const response = await search(q.query, { edition: q.edition });
      if (calls++ === 0) assert.equal(response.results[0]?.song_number, '6');
    }, async () => { await getPool('reader').end(); closed = true; });
    assert.deepEqual([calls, restarts, resumes, closed], [queries.length + 240, 20, 20, true]);
    assert.doesNotMatch(JSON.stringify(result), /secret|neon\.tech|ep-test|test-project|test-key|postgresql|br-test/);
  } finally { await db.drop(); }
});

test('rechecks the branch before every restart and aborts if protection changes', async () => {
  let protectedBranch = false;
  const neon = await control(config, async (_, method) => {
    assert.equal(method, undefined);
    return { endpoint, branch: { ...branch, protected: protectedBranch } };
  });
  protectedBranch = true;
  await assert.rejects(neon.restart(), /non-default branch/);
});

test('failed warmup closes the reader without a restart', async () => {
  let closes = 0;
  const neon = await control(config, async (_, method) => {
    assert.equal(method, undefined);
    return { endpoint, branch };
  });
  await assert.rejects(measure([{ query: 'x', edition: 'unknown' }], neon,
    async () => { throw new Error('UnknownEdition'); }, async () => { closes++; }), /UnknownEdition/);
  assert.equal(closes, 1);
});
