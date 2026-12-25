import { expect, test } from '@playwright/test';
import { withClient } from '@pg-tamil/sql/db';

test.use({ viewport: { width: 360, height: 760 } });
test('search, feedback and song context', async ({ page }) => {
  await page.goto('/');
  const query = 'muthai tharu pathi';
  await page.getByRole('searchbox').fill(query);
  await expect(page.locator('mark').first()).toHaveText('முத்தைத்தரு பத்தித்');
  await expect(page.getByText('Found across lines')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(page.getByText('Correct and Wrong save your search, the line and the time')).toBeVisible();
  await page.getByRole('button', { name: 'Correct' }).first().click();
  await expect(page.getByText('Feedback saved')).toBeVisible();
  await withClient(process.env.DATABASE_URL_WRITER!, async c => {
    expect((await c.query('SELECT query, verdict, rules_version FROM search_feedback')).rows)
      .toEqual([{ query, verdict: 'correct', rules_version: 1 }]);
  });
  await page.getByRole('link', { name: 'Song 6 · Line 1' }).click();
  await expect(page.locator('mark')).toHaveCount(1);
});

test('abstention and a match spanning two lines', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('zzzzqq');
  await expect(page.getByText('No confident match')).toBeVisible();
  await box.fill('முத்தை சரவண');
  await expect(page.getByText('Found across lines')).toBeVisible();
  await expect(page.getByText('No confident match')).toHaveCount(0);
  await page.getByRole('link', { name: 'Song 6 · Lines 1, 2' }).click();
  await expect(page.locator('mark')).toHaveCount(2);
});

test('feedback rejects invalid values and uses the server rules version', async ({ request }) => {
  const data = { query: 'zzzzqq', line_id: null, verdict: 'missing', rules_version: 999 };
  for (const change of [{ query: ' ' }, { verdict: 'correct' }, { line_id: -1 },
    { note: 'அ'.repeat(1001) }, { query: 'அ'.repeat(201) }, { note: 'a\0b' }]) {
    expect((await request.post('/api/feedback', { data: { ...data, ...change } })).status()).toBe(400);
  }
  expect((await request.post('/api/feedback', { data })).status()).toBe(204);
  await withClient(process.env.DATABASE_URL_WRITER!, async c => {
    const result = await c.query('SELECT rules_version FROM search_feedback WHERE query=$1', [data.query]);
    expect(result.rows).toEqual([{ rules_version: 1 }]);
  });
});

test('feedback bounds payloads and throttles bursts before writing', async ({ request }) => {
  const headers = { 'x-forwarded-for': '192.0.2.40' };
  const path = '/api/feedback';
  expect((await request.post(path, { headers, data: { note: 'x'.repeat(17000) } })).status()).toBe(413);
  const responses = await Promise.all(Array.from({ length: 30 }, () => request.post(path, { headers, data: {} })));
  expect(responses.filter(r => r.status() === 429)).toHaveLength(1);
});
