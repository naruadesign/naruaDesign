import { expect, test } from '@playwright/test';
import { latestLinkTo } from './mailpit';

// A fresh address and phone number per run so tests never collide.
const run = Date.now().toString().slice(-7);
const email = `e2e-${run}@example.com`;
const phone = `20255${run.slice(-5)}`; // US number, 202-55X-XXXX
const password = 'E2e test passphrase 1';
const newPassword = 'E2e test passphrase 2';

test('register → activate → sign in → settings → reset password → delete', async ({ page }) => {
  // Register
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Country calling code').selectOption('US');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // Signing in before activation is blocked
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/activate your account/i)).toBeVisible();

  // Activate from the email
  await page.goto(await latestLinkTo(email, 'Activate'));
  await expect(page.getByRole('heading', { name: 'Account activated' })).toBeVisible();
  await expect(page).toHaveURL(/\/verify-email$/); // token removed from the address bar

  // Sign in with "remember me"
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByText('Your account is active')).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Remember me').check();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // The header's user menu shows who is signed in, with the account links and Log out.
  await page.getByRole('button', { name: 'User menu' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Subscription' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Subscription' })).toHaveCount(0);

  const cookie = (await page.context().cookies()).find((c) => c.name === 'narua_session');
  expect(cookie?.httpOnly).toBe(true);
  expect((cookie?.expires ?? 0) * 1000 - Date.now()).toBeGreaterThan(399 * 86_400_000);

  // Without a plan or trial the dashboard shows only the plans (billing is off locally)
  await expect(page.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toHaveCount(0);

  // Header shows Dashboard instead of Login; signed-in users skip /login
  await page.goto('/login');
  await expect(page).toHaveURL(/\/dashboard$/);

  // Update phone number in settings
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('link', { name: 'Account settings' }).click();
  await expect(page.getByRole('heading', { name: 'Account settings' })).toBeVisible();
  await page.getByLabel('Country calling code').selectOption('GB');
  await page.getByLabel('Phone number').fill(`07400 ${run.slice(-6)}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Phone number saved.')).toBeVisible();
  await expect(page.getByText('This device')).toBeVisible();

  // Sign out, then reset the password via email
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/); // protected page

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/reset link is on its way/)).toBeVisible();

  await page.goto(await latestLinkTo(email, 'Reset'));
  await page.getByLabel('New password', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirm new password').fill(newPassword);
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByText('Your password was changed')).toBeVisible();

  // Old password no longer works, new one does, and ?next brings us back
  await page.goto('/login?next=%2Faccount');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/account$/);

  // Delete the account
  await page.getByRole('button', { name: 'Delete account…' }).click();
  await page.getByLabel('Enter your password to confirm').fill(newPassword);
  await page.getByRole('button', { name: 'Permanently delete my account' }).click();
  await expect(page.getByText('Your account has been deleted.')).toBeVisible();
});
