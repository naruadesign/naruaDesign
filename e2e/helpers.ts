import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import pg from 'pg';
import { latestLinkTo } from './mailpit';

/** Unique per run so tests never collide with old data. */
export const runId = Date.now().toString().slice(-7);

/** Registers through the UI and activates via the emailed link. */
export async function registerAndActivate(
  page: Page,
  email: string,
  phone: string,
  password: string,
) {
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Country calling code').selectOption('US');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  await page.goto(await latestLinkTo(email, 'Activate'));
  await page.getByRole('heading', { name: 'Account activated' }).waitFor();
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Runs the real CLI used to create the first owner. */
export function promote(email: string, role: 'owner' | 'admin') {
  execFileSync('npm', ['run', 'admin:promote', '-w', '@narua/api', '--', email, role], {
    stdio: 'pipe',
  });
}

/**
 * Gives a user an active Pro plan directly in the local database. (Stripe isn't configured
 * locally; the real Stripe flow is covered by the API's billing tests.)
 */
export async function grantPlan(email: string) {
  const client = new pg.Client({
    connectionString:
      process.env.DATABASE_URL ?? 'postgres://narua:narua_dev_password@127.0.0.1:5432/narua',
  });
  await client.connect();
  await client.query(
    `insert into subscriptions (user_id, stripe_subscription_id, stripe_customer_id, plan, interval, status, current_period_end, first_paid_at)
     select id, 'sub_e2e_' || id, 'cus_e2e_' || id, 'pro', 'month', 'active', now() + interval '30 days', now()
     from users where email = $1`,
    [email],
  );
  await client.end();
}

/** A normal browser's user agent: Playwright's default says "HeadlessChrome", which counts as a crawler. */
export const VISITOR_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
