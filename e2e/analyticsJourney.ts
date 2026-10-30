import { expect, type Browser, type Page } from '@playwright/test';
import { VISITOR_AGENT } from './helpers';

const report = async (page: Page) =>
  (await page.request.get('/api/admin/analytics?range=today&tz=UTC')).json();

/**
 * A visitor browses the public pages and presses "Book a call"; the signed-in owner then finds it
 * on the admin Analytics page. Run from the admin journey so no extra account has to be created
 * (sign-ups are limited to 5 per hour per address).
 */
export async function visitorShowsUpInAnalytics(browser: Browser, ownerPage: Page) {
  const visitor = await (await browser.newContext({ userAgent: VISITOR_AGENT })).newPage();
  await visitor.goto('/');
  await visitor.getByRole('link', { name: 'Book a call' }).click();
  await visitor.goto('/pricing');
  await visitor.goto('/about');

  // The beacons arrive a moment after the pages load.
  await expect
    .poll(
      async () => (await report(ownerPage)).pages.map((p: { label: string }) => p.label).sort(),
      {
        timeout: 20_000,
      },
    )
    .toEqual(expect.arrayContaining(['/', '/about', '/pricing']));
  await expect
    .poll(
      async () =>
        (await report(ownerPage)).events.find((e: { name: string }) => e.name === 'cta_click')
          .count,
    )
    .toBeGreaterThanOrEqual(1);

  // --- The Analytics page ---
  await ownerPage
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Analytics' })
    .click();
  await expect(ownerPage.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
  await ownerPage.getByRole('button', { name: 'Today' }).click();
  await expect(ownerPage.getByText('Page views', { exact: true }).first()).toBeVisible();
  await expect(ownerPage.getByText('Visitors', { exact: true }).first()).toBeVisible();
  const pages = ownerPage.getByRole('table').first();
  await expect(pages.getByRole('rowheader', { name: '/pricing' })).toBeVisible();
  await expect(pages.getByRole('rowheader', { name: '/about' })).toBeVisible();
  await expect(ownerPage.getByText('Button clicks (Get started, Book a call…)')).toBeVisible();

  // The chart has a table alternative.
  await ownerPage.getByRole('button', { name: 'Show table' }).click();
  await expect(ownerPage.getByRole('columnheader', { name: 'Page views' })).toBeVisible();
  await ownerPage.getByRole('button', { name: 'Show chart' }).click();

  // The owner's own visits are never counted.
  const before = await report(ownerPage);
  await ownerPage.goto('/pricing');
  await ownerPage.goto('/about');
  await ownerPage.waitForTimeout(1000);
  expect((await report(ownerPage)).totals.views).toBe(before.totals.views);
}
