import { expect, test } from '@playwright/test';

test('admin endpoints require the token', async ({ request }) => {
  for (const path of ['/admin/aliases', '/api/admin/aliases']) {
    expect((await request.get(path)).status()).toBe(401);
  }
  expect((await request.post('/api/admin/aliases', { headers: { 'x-admin-token': 'bad' } })).status()).toBe(401);
});

test('review a proposed spelling and disable it', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-admin-token': process.env.ADMIN_TOKEN! });
  const search = await page.request.get('/api/search?q=muthai&edition=pilot-edition');
  const line = (await search.json()).results[0].line_id;
  await page.goto('/admin/aliases');
  await page.getByLabel('Line ID').fill(String(line));
  await page.getByLabel('Start byte').fill('0');
  await page.getByLabel('End byte').fill('3');
  await page.getByLabel('Alias', { exact: true }).fill('முருகா');
  await page.getByLabel('Source').fill('Test');
  await page.getByText('Propose alias').click();
  await expect(page.locator('article')).toContainText('proposed');
  await expect(page.locator('article mark')).toHaveText('ம');
  await page.getByText('Approve', { exact: true }).click();
  await expect(page.locator('article')).toContainText('approved');
  await page.getByText('Disable', { exact: true }).click();
  await expect(page.locator('article')).toContainText('disabled');
});
