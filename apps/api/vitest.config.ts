import { defineConfig } from 'vitest/config';

/**
 * Two kinds of tests:
 * - unit (`npm test`): fast, in-memory fakes, no database needed.
 * - db (`npm run test:db`): real Postgres (database "narua_test"), for SQL-heavy features.
 *   Needs `npm run services:up`. Files are named *.db.test.ts and run one at a time.
 */
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['src/**/*.test.ts'], exclude: ['src/**/*.db.test.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['src/**/*.db.test.ts'],
          fileParallelism: false,
          globalSetup: './test/db.globalSetup.ts',
        },
      },
    ],
  },
});
