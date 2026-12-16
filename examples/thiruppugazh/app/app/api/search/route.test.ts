import { afterEach, expect, test, vi } from 'vitest';
import { search } from '@pg-tamil/lib/search/search';
import { GET } from './route.ts';

vi.mock('@pg-tamil/lib/search/search', () => ({ search: vi.fn() }));

function request(q = 'தமிழ்', signal?: AbortSignal) {
  const url = new URL('http://localhost/api/search?edition=pilot-edition');
  url.searchParams.set('q', q);
  return new Request(url, { signal });
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

test('the three-second deadline aborts a search even while waiting for a connection', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const started = Promise.withResolvers<AbortSignal>();
  vi.mocked(search).mockImplementationOnce((_q, opts) => {
    started.resolve(opts.signal!);
    return new Promise<never>(() => {});
  });
  const pending = GET(request());
  const signal = await started.promise;
  await vi.advanceTimersByTimeAsync(2999);
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(signal.aborted).toBe(true);
  const response = await pending;
  expect(response.status).toBe(504);
  expect(await response.json()).toMatchObject({ status: 'error', code: 'Timeout' });
  expect(vi.getTimerCount()).toBe(0);
});

test('a disconnected client does not start a search', async () => {
  const res = await GET(request('தமிழ்', AbortSignal.abort()));
  expect(res.status).toBe(504);
  expect(search).not.toHaveBeenCalled();
});

test.each([
  ['57014', 504, 'Timeout'],
  ['08006', 500, 'Internal'],
] as const)('database error %s returns a safe response', async (code, status, apiCode) => {
  vi.mocked(search).mockRejectedValueOnce(Object.assign(new Error('private database details'), { code }));
  const res = await GET(request());
  expect(res.status).toBe(status);
  const body = await res.json();
  expect(body).toEqual({ status: 'error', code: apiCode, message: expect.any(String) });
  expect(body.message).not.toContain('private');
});

test('query cap counts Unicode scalars after trimming Unicode White_Space', async () => {
  vi.mocked(search).mockRejectedValueOnce({ code: 'UnknownEdition' });
  const atLimit = '\u0085' + '𐐀'.repeat(200) + '\u0085';
  const res = await GET(request(atLimit));
  expect(await res.json()).toMatchObject({ code: 'UnknownEdition' });
  const over = await GET(request('\ufeff' + '𐐀'.repeat(200)));
  expect(await over.json()).toMatchObject({ code: 'QueryTooLong' });
  expect(search).toHaveBeenCalledTimes(1);
});
