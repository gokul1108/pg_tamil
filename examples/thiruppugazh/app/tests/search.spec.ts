import { expect, test } from '@playwright/test';

const path = '/api/search';
const edition = 'pilot-edition';

test('muthai tharu pathi returns song 6 line 1 with highlight 0..19', async ({ request }) => {
  const q = 'muthai tharu pathi';
  const res = await request.get(path, { params: { q, edition } });
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data).toMatchObject({ status: 'ok', query: q, rules_version: 1, bundle_sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(data.results[0]).toMatchObject({
    song_number: '6', line_no: 1, score: 6873, rank_tier: 'approximate',
    spans: [{ start: 0, end: 19, unit: 'utf16' }], matched_text: 'முத்தைத்தரு பத்தித்',
  });
  expect(data).not.toHaveProperty('candidates');
});

for (const [q, code, target] of [
  ['அ'.repeat(201), 'QueryTooLong', edition],
  ['123…', 'EmptyQuery', edition],
  ['பள்ளி', 'UnknownEdition', 'unknown'],
]) {
  test(`400 ${code}`, async ({ request }) => {
    const res = await request.get(path, { params: { q: q!, edition: target! } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ status: 'error', code, message: expect.any(String) });
  });
}

test('31st request in a burst is rate limited independently per IP', async ({ request }) => {
  const options = { params: { q: 'தமிழ்', edition }, headers: { 'x-forwarded-for': '192.0.2.17' } };
  const requests = await Promise.all(Array.from({ length: 31 }, () => request.get(path, options)));
  expect(requests.filter(r => r.status() === 200)).toHaveLength(30);
  const limited = requests.find(r => r.status() === 429);
  expect(await limited?.json()).toMatchObject({ status: 'error', code: 'RateLimited' });
  const another = await request.get(path, { ...options, headers: { 'x-forwarded-for': '192.0.2.18' } });
  expect(another.status()).toBe(200);
});
