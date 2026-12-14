// T2.3: the Node route loads the WASM core in a production build.
//
// Playwright starts `next start` (see playwright.config.ts), so this runs
// against the output of `next build`, never `next dev`.
// The expected letters are the C3 golden row for தமிழ், from contracts.md.

import { expect, test } from '@playwright/test';

test('analyze returns three letters for தமிழ் in a production build', async ({ request }) => {
  const res = await request.get(`/api/analyze?q=${encodeURIComponent('தமிழ்')}`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok', letters: ['த', 'மி', 'ழ்'] });
});

// C1: a query is at most 200 scalars after trimming Unicode White_Space.
// U+0085 is White_Space (JS trim() would keep it); அ is one scalar.
test('a query of 200 scalars after trimming is accepted', async ({ request }) => {
  const q = ` \u0085${'அ'.repeat(200)}  `;
  const res = await request.get(`/api/analyze?q=${encodeURIComponent(q)}`);
  expect(res.status()).toBe(200);
  expect((await res.json()).letters).toHaveLength(200);
});

test('a query of 201 scalars is QueryTooLong', async ({ request }) => {
  const res = await request.get(`/api/analyze?q=${encodeURIComponent('அ'.repeat(201))}`);
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ status: 'error', error: { code: 'QueryTooLong', scalars: 201 } });
});
