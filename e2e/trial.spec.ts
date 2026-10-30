import { expect, test } from '@playwright/test';
import { registerAndActivate, runId, signIn } from './helpers';

const email = `trial-${runId}@example.com`;
const password = 'E2e trial passphrase 1';

test('free trial: confirm dialog → tasks dashboard → No ends it → plans without the trial', async ({
  page,
}) => {
  await registerAndActivate(
    page,
    email,
    '949 232 9897'.replace(/9897$/, runId.slice(-4)),
    password,
  );
  await signIn(page, email, password);

  // Start the trial: the dialog says From / To and has Confirm and Cancel.
  await page.getByRole('button', { name: /Start 7-day free trial/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('From')).toBeVisible();
  await expect(dialog.getByText('To', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/expires in 7 days/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: /Start 7-day free trial/ }).click();
  await dialog.getByRole('button', { name: 'Confirm' }).click();

  // Trial dashboard: no plan cards, a task list with "Add Task", and the Yes/No question.
  await expect(page.getByText('Continue subscription?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add Task' })).toBeVisible();

  // The subscription panel is expanded and sits above the "Dashboard" title; collapsed it is one line.
  const panel = page.getByRole('button', { name: /^Subscription/ });
  await expect(panel).toHaveAttribute('aria-expanded', 'true');
  await panel.click();
  await expect(panel).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).toContainText('Free trial · Pro access · expires');
  await expect(page.getByText('Continue subscription?')).toHaveCount(0);
  await panel.click();
  await expect(page.getByText('Continue subscription?')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toHaveCount(0);

  // "Yes" goes to the plans page, where the free trial is no longer offered.
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page).toHaveURL(/\/plans$/);
  await expect(page.getByRole('button', { name: /free trial/ })).toHaveCount(0);

  // "No" ends the trial at once and warns about the deactivation date.
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, end my trial' }).click();
  await expect(page.getByText(/already used your free trial/)).toBeVisible();
  await expect(page.getByText(/will be deactivated/)).toBeVisible();
  await expect(page.getByText('Continue subscription?')).toHaveCount(0);
});
