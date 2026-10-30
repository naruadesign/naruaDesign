import { expect, test } from '@playwright/test';

/** "2026-10-23T15:00" for a moment some days from now, as the date-time picker expects it. */
function pickerValue(daysFromNow: number) {
  const d = new Date(Date.now() + daysFromNow * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test('contact form: no subject, a call date and time with the country, and clear errors', async ({
  page,
}) => {
  await page.goto('/contact');
  const form = page.locator('form');

  // The subject field is gone; the call request fields are there.
  await expect(form.getByLabel('Subject')).toHaveCount(0);
  const when = form.getByLabel('Preferred date and time');
  await expect(when).toHaveAttribute('type', 'datetime-local');
  const country = form.getByLabel('Country', { exact: true });
  await expect(country).toBeVisible();
  expect(await country.locator('option').count()).toBeGreaterThan(200);
  await expect(country.locator('option[value="IN"]')).toHaveText('India');

  // The browser's time zone is shown so the time is unambiguous.
  await expect(form.getByText(/^Your time zone: \S+/)).toBeVisible();
  // The country is pre-filled from the browser language (en-US in the test browser).
  await expect(country).toHaveValue(/^[A-Z]{2}$/);

  // Required: name, email, phone, date and time, message.
  await form.getByRole('button', { name: 'Send message' }).click();
  await expect(form.getByText('Please enter your name')).toBeVisible();
  await expect(form.getByText('Please choose a date and time')).toBeVisible();

  // A time in the past is refused with a clear message; a time in the near future is accepted.
  await when.fill(pickerValue(-2));
  await form.getByRole('button', { name: 'Send message' }).click();
  await expect(form.getByText('Please choose a time in the future')).toBeVisible();

  await form.getByLabel('Name').fill('Ada Lovelace');
  await form.getByLabel('Email').fill('ada@example.com');
  await form.getByLabel('Phone number').fill('949-232-9897');
  await country.selectOption({ label: 'India' });
  await when.fill(pickerValue(3));
  await form.getByLabel('Message').fill('I would like a new logo for my company.');
  await form.getByRole('button', { name: 'Send message' }).click();
  await expect(form.getByText('Please choose a date and time')).toHaveCount(0);
  await expect(form.getByText('Please choose a time in the future')).toHaveCount(0);
});
