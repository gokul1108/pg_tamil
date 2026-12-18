import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

type Query = { query: string; edition: string };
type Api = (path: string, method?: 'POST') => Promise<any>;
type Wait = (ms: number) => Promise<unknown>;
class BenchmarkError extends Error {}

export function parseQueries(input: string): Query[] {
  const rows = input.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  if (!rows.length || rows.some(row => typeof row?.query !== 'string' || !row.query.trim() ||
    typeof row.edition !== 'string' || !row.edition.trim())) throw new BenchmarkError('Invalid query file');
  return rows;
}

export function target(env: NodeJS.ProcessEnv) {
  if (!env.NEON_API_KEY || !env.DATABASE_URL_READER || !env.NEON_PROJECT_ID ||
      !/^[a-z0-9-]+$/.test(env.NEON_PROJECT_ID)) throw new BenchmarkError('Missing or invalid Neon configuration');
  const reader = new URL(env.DATABASE_URL_READER);
  const match = /^(ep-[a-z0-9-]+)-pooler(\.[a-z0-9.-]+\.neon\.tech)$/.exec(reader.hostname);
  if (!match || reader.username !== 'tamil_reader' || !/^postgres(ql)?:$/.test(reader.protocol) ||
      [...reader.searchParams.keys()].some(k => !['sslmode', 'channel_binding'].includes(k))) {
    throw new BenchmarkError('Expected a pooled Neon tamil_reader URL');
  }
  return { endpoint: match[1]!, host: match[1]! + match[2]!, project: env.NEON_PROJECT_ID };
}

function client(project: string, key: string): Api {
  return async (path, method = undefined) => {
    const response = await fetch(`https://console.neon.tech/api/v2/projects/${project}/${path}`, {
      method: method ?? 'GET', headers: { Authorization: 'Bearer ' + key },
      redirect: 'error', signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new BenchmarkError('Neon API returned HTTP ' + response.status);
    return response.json();
  };
}

export async function control(config: ReturnType<typeof target>, api: Api, wait: Wait = sleep) {
  const path = 'endpoints/' + config.endpoint;
  const describe = async () => {
    const { endpoint: e } = await api(path);
    if (e.id !== config.endpoint || e.host !== config.host || e.project_id !== config.project ||
        !/^br-[a-z0-9-]+$/.test(e.branch_id) || e.disabled !== false) {
      throw new BenchmarkError('Endpoint mismatch or disabled compute');
    }
    return e;
  };
  const initial = await describe();
  const branchId = initial.branch_id;
  async function checkBranch() {
    const { branch } = await api('branches/' + branchId);
    if (branch.id !== branchId || branch.default !== false || branch.protected !== false) {
      throw new BenchmarkError('Use a dedicated unprotected non-default branch');
    }
  }
  await checkBranch();
  const { region_id: region, autoscaling_limit_min_cu: min, autoscaling_limit_max_cu: max,
    suspend_timeout_seconds: timeout } = initial;
  if (typeof region !== 'string' || !/^(aws|azure|gcp)-[a-z0-9-]+$/.test(region) ||
      !Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min ||
      !Number.isInteger(timeout) || timeout < 0 || timeout > 604800 || initial.pooler_mode !== 'transaction') {
    throw new BenchmarkError('Check compute configuration and enable scale to zero');
  }
  const seconds = timeout === 0 ? 300 : timeout;
  async function state() {
    const e = await describe();
    if (e.branch_id !== branchId || e.suspend_timeout_seconds !== timeout ||
        e.autoscaling_limit_min_cu !== min || e.autoscaling_limit_max_cu !== max) {
      throw new BenchmarkError('Compute changed during benchmark');
    }
    return e.pending_state || e.current_state === 'init' ? 'transitioning' : e.current_state;
  }
  async function until(done: () => Promise<boolean>) {
    for (let i = 0; i < 60; i++) {
      if (await done()) return;
      await wait(2000);
    }
    throw new BenchmarkError('Timed out waiting for Neon');
  }
  return {
    metadata: { region, compute_cu: { min, max }, pool_mode: 'transaction', suspend_timeout_seconds: seconds },
    async restart() {
      await checkBranch();
      if (await state() !== 'active') throw new BenchmarkError('Expected active endpoint');
      const { operations } = await api(path + '/restart', 'POST');
      if (!Array.isArray(operations) || !operations.length) throw new BenchmarkError('Missing restart operations');
      for (const { id } of operations) {
        if (typeof id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(id)) throw new BenchmarkError('Invalid operation');
        await until(async () => {
          const { operation } = await api('operations/' + id);
          if (operation.status === 'finished') return true;
          if (['scheduling', 'running'].includes(operation.status)) return false;
          throw new BenchmarkError('Restart failed');
        });
      }
      await until(async () => await state() === 'active');
    },
    async suspend() {
      await wait((seconds + 1) * 1000);
      await until(async () => await state() === 'idle');
    },
  };
}

export async function measure(queries: Query[], neon: Awaited<ReturnType<typeof control>>,
  run: (q: Query) => Promise<unknown>, close: () => Promise<void>, now = () => performance.now()) {
  async function samples(count: number, prepare?: () => Promise<void>) {
    const times: number[] = [];
    for (let i = 0; i < count; i++) {
      if (prepare) {
        await close();
        await prepare();
      }
      const query = queries[i % queries.length]!;
      const start = now();
      await run(query);
      times.push(Math.round((now() - start) * 1000));
    }
    times.sort((a, b) => a - b);
    const percentile = (p: number) => times[Math.ceil(count * p) - 1]!;
    return { count, p50_us: percentile(0.5), p95_us: percentile(0.95) };
  }
  try {
    for (const q of queries) await run(q);
    return {
      ...neon.metadata,
      warm: await samples(200),
      cold_cache: await samples(20, neon.restart),
      resume: await samples(20, neon.suspend),
    };
  } finally { await close(); }
}

async function main() {
  const { values } = parseArgs({ options: { queries: { type: 'string' } } });
  if (!values.queries) throw new BenchmarkError('Supply --queries <file.jsonl>');
  const queries = parseQueries(await readFile(values.queries, 'utf8'));
  const config = target(process.env);
  process.env.DATABASE_DRIVER = 'neon';
  const { getPool } = await import('@pg-tamil/lib/db/client');
  const { search } = await import('@pg-tamil/lib/search/search');
  const neon = await control(config, client(config.project, process.env.NEON_API_KEY!));
  const report = await measure(queries, neon, q => search(q.query, { edition: q.edition }),
    () => getPool('reader').end());
  const dir = new URL('../benchmarks/thiruppugazh/reports/', import.meta.url);
  await mkdir(dir, { recursive: true });
  const temp = new URL(`.latency-${process.pid}.tmp`, dir);
  await writeFile(temp, JSON.stringify(report, null, 2) + '\n');
  await rename(temp, new URL('neon-latency.json', dir));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => {
    // Driver errors and API payloads may contain credentials.
    console.error(error instanceof BenchmarkError ? error.message : 'Latency benchmark failed');
    process.exitCode = 1;
  });
}
