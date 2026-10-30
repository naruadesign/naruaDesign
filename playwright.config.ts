import { defineConfig } from '@playwright/test';

/**
 * Browser tests that click through the real app (web + API + Postgres + Mailpit).
 * Start the services first: `npm run services:up && npm run db:migrate -w @narua/api`
 * Then: `npm run test:e2e`
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5173',
    // Uses your installed Google Chrome, so no extra browser download is needed.
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run dev:api',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: true,
    },
    {
      command: 'npm run dev:web',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
    },
  ],
});
