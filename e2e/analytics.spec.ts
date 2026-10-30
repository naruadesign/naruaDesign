import { expect, test } from '@playwright/test';
import { VISITOR_AGENT } from './helpers';

test('the opt-out on the Privacy page stops the counting', async ({ browser }) => {
  const page = await (await browser.newContext({ userAgent: VISITOR_AGENT })).newPage();
  await page.goto('/privacy');
  // The page is pre-rendered: a click before the app has started is lost, so wait until it is saved.
  await expect(async () => {
    await page.getByLabel(/Do not count my visits/).check();
    expect(await page.evaluate(() => localStorage.getItem('narua-no-analytics'))).toBe('1');
  }).toPass();

  const counted: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/analytics/')) counted.push(request.url());
  });
  await page.goto('/about');
  await page.goto('/pricing');
  await page.waitForTimeout(1000);
  expect(counted).toEqual([]);

  // The choice survives a reload and can be undone.
  await page.goto('/privacy');
  await expect(page.getByLabel(/Do not count my visits/)).toBeChecked();
  await page.getByLabel(/Do not count my visits/).uncheck();
  await page.goto('/about');
  await expect.poll(() => counted.length).toBeGreaterThan(0);
});
