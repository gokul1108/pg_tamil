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
