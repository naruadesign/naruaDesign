import { expect, test } from '@playwright/test';
import { grantPlan, registerAndActivate, runId, signIn } from './helpers';

const email = `task-${runId}@example.com`;
const password = 'E2e task passphrase 1';

test('client task form: required fields, template, attachment, then the project page', async ({
  page,
}) => {
  await registerAndActivate(
    page,
    email,
    '949 233 0000'.replace(/0000$/, runId.slice(-4)),
    password,
  );
  await grantPlan(email);
  await signIn(page, email, password);

  await page.getByRole('link', { name: 'Add Task' }).click();
  await expect(page.getByRole('heading', { name: 'New task' })).toBeVisible();

  // The text area starts from the template headings.
  const editor = page.locator('.ProseMirror');
  await expect(editor.getByRole('heading', { name: 'Provide detailed description' })).toBeVisible();
  await expect(editor.getByRole('heading', { name: 'Any useful links I can refer' })).toBeVisible();
  await expect(editor.getByRole('heading', { name: 'Key Notes' })).toBeVisible();

  // Project name, task type, priority and summary are required.
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByText('Please enter a project name')).toBeVisible();
  await expect(page.getByText('Please choose a task type')).toBeVisible();
  await expect(page.getByText('Please choose a priority')).toBeVisible();
  await expect(page.getByText('Please enter a summary')).toBeVisible();

  // The drop-downs offer exactly the agreed values.
  const types = await page.getByLabel('Task Type').locator('option').allTextContents();
  expect(types).toEqual([
    'Choose a task type',
    'Digital Design',
    'Experience Design',
    'Component Development',
    'Web Development',
    'Others',
  ]);
  const priorities = await page.getByLabel('Priority').locator('option').allTextContents();
  expect(priorities).toEqual(['Choose a priority', 'Blocker', 'Critical', 'High', 'Medium', 'Low']);

  await page.getByLabel('Project Name').fill('Company website refresh');
  await page.getByLabel('Task Type').selectOption('web_development');
  await page.getByLabel('Priority').selectOption('high');
  await page.getByLabel('Summary').fill('Refresh the home page and pricing.');

  // The whole box is clickable (it opens the file chooser), and files can be dragged onto it.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByText('Drag & drop files here, or click to browse').click(),
  ]);
  await chooser.setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(page.getByText('notes.txt')).toBeVisible();
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['%PDF-1.4\n'], 'dropped.pdf', { type: 'application/pdf' }));
    return transfer;
  });
  await page.locator('label[for=attachments]').dispatchEvent('drop', { dataTransfer });
  await expect(page.getByText('dropped.pdf')).toBeVisible();

  // Attachments are optional; a wrong type is refused in the browser, a PDF is accepted.
  await page.locator('input[type=file]').setInputFiles([
    { name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
    { name: 'brief.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') },
  ]);
  await expect(page.getByText(/setup.exe: this file type is not accepted/)).toBeVisible();
  await expect(page.getByText('brief.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Create task' }).click();

  // The dashboard opens on the new task: a list on the left, three tabs on the right.
  await expect(page).toHaveURL(/\/dashboard\?task=[0-9a-f-]{36}$/);
  await expect(page.getByRole('button', { name: /Refresh the home page/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Company website refresh' })).toBeVisible();

  // The tabs open on Narua Response; Details shows what the client wrote.
  await expect(page.getByRole('tab', { name: 'Narua Response' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'Details' }).click();
  // Details: read-only fields with what the client wrote, and the attachment.
  const projectName = page.getByLabel('Project Name');
  await expect(projectName).toHaveValue('Company website refresh');
  await expect(projectName).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('Task Type')).toHaveValue('Web Development');
  await expect(page.getByLabel('Priority')).toHaveValue('High');
  await expect(page.getByLabel('Summary')).toHaveValue('Refresh the home page and pricing.');
  await expect(page.getByLabel('Summary')).toHaveAttribute('readonly', '');
  const download = page.getByRole('link', { name: 'brief.pdf' });
  await expect(download).toHaveAttribute('href', /\/api\/files\/task-files\//);

  // One task at a time: Add Task is disabled while this task is not done.
  await expect(page.getByRole('button', { name: 'Add Task' })).toBeDisabled();
  await expect(page.getByText(/one open task at a time/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add Task' })).toHaveCount(0);

  // Tab 2 (Narua Response): the team's status; nothing posted yet.
  await page.getByRole('tab', { name: 'Narua Response' }).click();
  await expect(page.getByRole('tabpanel').getByText('Requested')).toBeVisible();
  await expect(page.getByText('No updates yet.')).toBeVisible();

  // Tab 3 (Chat): send a message and see it in the conversation.
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText('No messages yet.')).toBeVisible();
  await page.getByLabel('Message').fill('Hello team, any questions?');
  await page.getByLabel('Message').press('Enter');
  await expect(page.getByRole('log').getByText('Hello team, any questions?')).toBeVisible();
  await expect(page.getByRole('log').getByText(/^You · /)).toBeVisible();

  // Search and sort in the list.
  await page.getByLabel('Search tasks').fill('zzz-no-match');
  await expect(page.getByText('No tasks match your search.')).toBeVisible();
  await page.getByLabel('Search tasks').fill('website');
  await expect(page.getByRole('button', { name: /Refresh the home page/ })).toBeVisible();
  const sorts = await page.getByLabel('Sort tasks').locator('option').allTextContents();
  expect(sorts).toEqual([
    'Newest first',
    'Oldest first',
    'Priority (most urgent)',
    'Status (open first)',
    'Name (A–Z)',
  ]);

  // Close task (top right, next to the title): confirm, then it is Done and Add Task is back.
  await page.getByRole('button', { name: 'Close task' }).click();
  await expect(page.getByText(/This cannot be undone/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep it open' }).click();
  await expect(page.getByRole('button', { name: 'Add Task' })).toBeDisabled();
  await page.getByRole('button', { name: 'Close task' }).click();
  await page.getByRole('button', { name: 'Yes, close task' }).click();
  await expect(page.getByRole('button', { name: 'Close task' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add Task' })).toBeVisible();
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText(/chat is read-only/)).toBeVisible();

  // The old project address opens the same task in the dashboard.
  const taskId = new URL(page.url()).searchParams.get('task');
  await page.goto(`/projects/${taskId}`);
  await expect(page).toHaveURL(/\/dashboard\?task=/);
});
