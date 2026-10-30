import { expect, test } from '@playwright/test';

test('paid plan buttons go to checkout for the chosen billing period', async ({ page }) => {
  await page.goto('/#pricing');
  const pro = page.getByRole('link', { name: 'Subscribe to Pro' });
  await expect(pro).toHaveAttribute('href', '/subscribe?plan=pro&interval=month');

  await page.getByRole('button', { name: /Yearly/ }).click();
  await expect(pro).toHaveAttribute('href', '/subscribe?plan=pro&interval=year');
  await expect(page.getByText('$20.5k')).toBeVisible();

  // Signed-out visitors are asked to sign in first, then come back to checkout
  await pro.click();
  await expect(page).toHaveURL(/\/login\?next=%2Fsubscribe%3Fplan%3Dpro%26interval%3Dyear$/);
});
