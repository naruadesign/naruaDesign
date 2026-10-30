import { expect, test } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import sharp from 'sharp';
import { visitorShowsUpInAnalytics } from './analyticsJourney';
import { grantPlan, promote, registerAndActivate, runId, signIn } from './helpers';
import { latestLinkTo } from './mailpit';

const owner = {
  email: `owner-${runId}@example.com`,
  phone: `20256${runId.slice(-5)}`,
  password: 'Owner passphrase 1',
};
const client = {
  email: `client-${runId}@example.com`,
  phone: `20257${runId.slice(-5)}`,
  password: 'Client passphrase 1',
};

const totp = (secret: string, offsetSeconds = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({
    timestamp: Date.now() + offsetSeconds * 1000,
  });

const png = (color: string) =>
  sharp({ create: { width: 1200, height: 800, channels: 3, background: color } })
    .png()
    .toBuffer();

test('owner sets up 2FA, manages a client task; the client sees it', async ({ browser }) => {
  test.setTimeout(120_000);
  const ownerPage = await (await browser.newContext()).newPage();
  const clientPage = await (await browser.newContext()).newPage();

  // --- Accounts ---
  await registerAndActivate(ownerPage, owner.email, owner.phone, owner.password);
  promote(owner.email, 'owner');
  await registerAndActivate(clientPage, client.email, client.phone, client.password);

  // --- Owner: first sign-in forces 2FA setup ---
  await signIn(ownerPage, owner.email, owner.password);
  await expect(ownerPage.getByRole('heading', { name: 'Set up two-factor sign-in' })).toBeVisible();
  await expect(ownerPage.getByAltText('QR code for your authenticator app')).toBeVisible();
  await ownerPage.getByText("Can't scan? Enter this key instead").click();
  const secret = (await ownerPage.locator('details code').textContent())!.trim();
  await ownerPage.getByLabel('Then enter the 6-digit code it shows').fill(totp(secret));
  await ownerPage.getByRole('button', { name: 'Turn on two-factor sign-in' }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible();
  await expect(ownerPage.locator('ul li')).toHaveCount(10);
  await ownerPage.getByRole('link', { name: /saved them/ }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Overview' })).toBeVisible();

  // --- Client without a plan: only the plans ---
  await signIn(clientPage, client.email, client.password);
  await expect(clientPage).toHaveURL(/\/dashboard$/);
  await expect(clientPage.getByRole('heading', { name: 'Choose a plan' })).toBeVisible();

  // --- Client with a plan writes the task (admins cannot create or edit tasks) ---
  await grantPlan(client.email);
  await clientPage.goto('/dashboard');
  await clientPage.getByRole('link', { name: 'Add Task' }).click();
  await clientPage.getByLabel('Project Name').fill('Brand refresh');
  await clientPage.getByLabel('Task Type').selectOption('digital_design');
  await clientPage.getByLabel('Priority').selectOption('high');
  await clientPage.getByLabel('Summary').fill('New logo and colour palette');
  await clientPage
    .locator('#attachments')
    .setInputFiles([{ name: 'brief.png', mimeType: 'image/png', buffer: await png('#556677') }]);
  await clientPage.getByRole('button', { name: 'Create task' }).click();
  await expect(clientPage).toHaveURL(/\/dashboard\?task=/);

  // --- Owner: open that task from the Tasks list ---
  await ownerPage
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: 'Tasks' })
    .click();
  // The row of this client's task (other runs may have left tasks with the same name).
  await ownerPage
    .getByRole('row', { name: new RegExp(client.email) })
    .getByRole('link', { name: 'Brand refresh' })
    .click();
  await expect(ownerPage.getByRole('heading', { name: 'Brand refresh' })).toBeVisible();
  const tabs = await ownerPage.getByRole('tab').allTextContents();
  expect(tabs.map((t) => t.replace(/\d+ new$/, ''))).toEqual([
    'Client Task',
    'Provide Update',
    'History',
    'Chat with the client',
  ]);

  // --- Client Task tab (the first one): read-only, with the client's own attachment ---
  await expect(ownerPage.getByRole('tab', { name: 'Client Task' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const clientTab = ownerPage.getByRole('tabpanel');
  await expect(clientTab.getByText('Project name')).toBeVisible();
  await expect(clientTab.getByText('Brand refresh')).toBeVisible();
  await expect(clientTab.getByRole('heading', { name: 'Summary' })).toBeVisible();
  await expect(clientTab.getByText('New logo and colour palette')).toBeVisible();
  await expect(clientTab.locator('input, textarea, select')).toHaveCount(0);
  await expect(
    ownerPage.getByRole('heading', { name: 'Provide detailed description' }),
  ).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect(ownerPage.locator('input[type=file]')).toHaveCount(0);
  const own = ownerPage.getByRole('img', { name: 'brief.png' });
  await expect(own).toBeVisible();
  await expect(ownerPage.getByRole('link', { name: 'Download brief.png' })).toHaveAttribute(
    'href',
    /\/api\/files\/task-images\/[\w-]+\/full/,
  );

  // --- Chat: a new client message shows on the owner's Chat tab until it is opened ---
  await clientPage.getByRole('tab', { name: 'Chat' }).click();
  await clientPage.getByLabel('Message').fill('Hello team, any questions?');
  await clientPage.getByLabel('Message').press('Enter');
  await expect(clientPage.getByRole('log').getByText('Hello team, any questions?')).toBeVisible();
  await expect(ownerPage.getByLabel('1 new')).toBeVisible({ timeout: 20_000 });
  await ownerPage.getByRole('tab', { name: /Chat with the client/ }).click();
  await expect(ownerPage.getByRole('log').getByText('Hello team, any questions?')).toBeVisible();
  await expect(ownerPage.getByLabel('1 new')).toHaveCount(0);
  // Live: the client sees "typing" while the owner types, and the reply arrives faster than the
  // 5-second polling could deliver it (the WebSocket pushes it).
  await ownerPage.getByLabel('Message').pressSequentially('Thanks, we are on it.');
  await expect(clientPage.getByText('Narua team is typing')).toBeVisible({ timeout: 3_000 });
  await ownerPage.getByLabel('Message').press('Enter');
  await expect(ownerPage.getByRole('log').getByText('Thanks, we are on it.')).toBeVisible();
  await expect(clientPage.getByRole('log').getByText('Thanks, we are on it.')).toBeVisible({
    timeout: 2_500,
  });
  await expect(clientPage.getByText('Narua team is typing')).toHaveCount(0);

  // --- Provide Update tab: an update with a link and attachments (emailed), and an internal note ---
  await ownerPage.getByRole('tab', { name: 'Provide Update' }).click();
  await ownerPage.getByLabel('New update').fill('First concepts are ready for review.');
  await ownerPage.getByRole('button', { name: '+ Add link' }).click();
  await ownerPage.getByLabel('Link 1 label').fill('Figma');
  await ownerPage.getByLabel('Link 1 address').fill('https://figma.com/file/demo');
  await ownerPage.locator('#update-attachments').setInputFiles([
    { name: 'concept-a.png', mimeType: 'image/png', buffer: await png('#8C6C66') },
    { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') },
  ]);
  await expect(ownerPage.getByText('notes.pdf')).toBeVisible();
  // Safe default: the internal-note box is ticked and the only button saves a draft.
  await expect(ownerPage.getByLabel(/Internal note/)).toBeChecked();
  await expect(ownerPage.getByRole('button', { name: 'Post update' })).toHaveCount(0);
  await ownerPage.getByLabel(/Internal note/).uncheck();
  await expect(ownerPage.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
  await ownerPage.getByRole('button', { name: 'Post update' }).click();
  await expect(ownerPage.getByText('Update posted and emailed to the client.')).toBeVisible();
  await expect(ownerPage.getByLabel(/Internal note/)).toBeChecked(); // back to the safe default
  await ownerPage.getByRole('tab', { name: 'History' }).click();
  await expect(ownerPage.getByText('First concepts are ready for review.')).toBeVisible();
  await expect(ownerPage.getByRole('img', { name: 'concept-a.png' })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Provide Update' }).click();

  await ownerPage.getByLabel('New update').fill('Client prefers warm tones.');
  await ownerPage
    .locator('#update-attachments')
    .setInputFiles([
      { name: 'secret-ref.png', mimeType: 'image/png', buffer: await png('#112233') },
    ]);
  // Status, progress and due date are part of the same form (no separate Save status button).
  await expect(ownerPage.getByRole('button', { name: 'Save status' })).toHaveCount(0);
  await ownerPage.getByRole('combobox', { name: 'Status' }).selectOption('done');
  await ownerPage.getByRole('button', { name: 'Save draft' }).click();
  await expect(ownerPage.getByText('Draft saved. It is not sent to the client.')).toBeVisible();

  // --- Client: own attachment under Details; the team's update, link and files under Narua Response ---
  await clientPage.goto('/dashboard');
  await clientPage.getByRole('button', { name: /New logo and colour palette/ }).click();
  await expect(clientPage.getByRole('heading', { name: 'Brand refresh' })).toBeVisible();
  await clientPage.getByRole('tab', { name: 'Details' }).click();
  const brief = clientPage.getByRole('img', { name: 'brief.png' });
  await expect(brief).toBeVisible();
  await expect
    .poll(() => brief.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await expect(clientPage.getByRole('img', { name: 'concept-a.png' })).toHaveCount(0);

  await clientPage.getByRole('tab', { name: 'Narua Response' }).click();
  const response = clientPage.getByRole('tabpanel');
  await expect(response.getByText('Done', { exact: true })).toBeVisible();
  await expect(response.getByText('First concepts are ready for review.')).toBeVisible();
  await expect(response.getByRole('link', { name: 'Figma ↗' })).toBeVisible();
  const concept = response.getByRole('img', { name: 'concept-a.png' });
  await expect(concept).toBeVisible();
  await expect
    .poll(() => concept.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await expect(response.getByRole('link', { name: 'notes.pdf' })).toHaveAttribute(
    'href',
    /\/api\/files\/task-files\//,
  );
  // Never the internal note or its picture.
  await expect(clientPage.getByText('Client prefers warm tones.')).toHaveCount(0);
  await expect(clientPage.getByRole('img', { name: 'secret-ref.png' })).toHaveCount(0);

  // --- Done: the chat is read-only for the client too ---
  await clientPage.getByRole('tab', { name: 'Chat' }).click();
  await expect(clientPage.getByRole('log').getByText('Thanks, we are on it.')).toBeVisible();
  await expect(clientPage.getByText(/chat is read-only/)).toBeVisible();

  // --- Client was emailed for the update and completion ---
  expect(
    await latestLinkTo(client.email, 'Update on "Brand refresh"', /\/projects\/[\w-]+/),
  ).toContain('/projects/');
  expect(await latestLinkTo(client.email, 'Done: "Brand refresh"', /\/projects\/[\w-]+/)).toContain(
    '/projects/',
  );

  // --- Clients cannot open the admin panel ---
  await clientPage.goto('/admin');
  await expect(clientPage).toHaveURL(/\/dashboard$/);

  // --- Owner signs in again: password + authenticator code ---
  await ownerPage.goto('/admin');
  await ownerPage.getByRole('link', { name: 'Admin' }).first().waitFor();
  await ownerPage.context().clearCookies();
  await signIn(ownerPage, owner.email, owner.password);
  await expect(ownerPage.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await ownerPage.getByLabel('Authentication code').fill('000000');
  await ownerPage.getByRole('button', { name: 'Verify' }).click();
  await expect(ownerPage.getByText('That code is not valid.')).toBeVisible();
  await ownerPage.getByLabel('Authentication code').fill(totp(secret, 30));
  await ownerPage.getByRole('button', { name: 'Verify' }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Overview' })).toBeVisible();
  // --- Site analytics: a visitor's page views and button click show up for the owner ---
  await visitorShowsUpInAnalytics(browser, ownerPage);
});
