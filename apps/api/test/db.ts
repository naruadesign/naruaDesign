import { createDb } from '../src/db/client';
import { createAdminRepository } from '../src/modules/admin/admin.repository';
import { createAnalyticsRepository } from '../src/modules/analytics/analytics.repository';
import { createEmailTokensRepository } from '../src/modules/auth/emailTokens.repository';
import { createRecoveryCodesRepository } from '../src/modules/auth/recoveryCodes.repository';
import { createSessionsRepository } from '../src/modules/auth/sessions.repository';
import { createBillingRepository } from '../src/modules/billing/billing.repository';
import { createContactRepository } from '../src/modules/contact/contact.repository';
import { createSmsRepository } from '../src/modules/sms/sms.repository';
import { createTasksRepository } from '../src/modules/tasks/tasks.repository';
import { createTrialsRepository } from '../src/modules/trial/trial.repository';
import { createUsersRepository } from '../src/modules/users/users.repository';
import { createTestDeps } from './fakes';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://narua:narua_dev_password@127.0.0.1:5432/narua_test';

/** Same as createTestDeps, but every repository talks to the real test database. */
export function createDbTestDeps(options?: Parameters<typeof createTestDeps>[0]) {
  const base = createTestDeps(options);
  const { db, pool } = createDb(TEST_DATABASE_URL);
  base.deps.repositories = {
    contact: createContactRepository(db),
    users: createUsersRepository(db),
    sessions: createSessionsRepository(db),
    tokens: createEmailTokensRepository(db),
    billing: createBillingRepository(db),
    sms: createSmsRepository(db),
    recovery: createRecoveryCodesRepository(db),
    admin: createAdminRepository(db),
    tasks: createTasksRepository(db),
    trials: createTrialsRepository(db),
    analytics: createAnalyticsRepository(db),
  };

  /** Empties every table so each test starts clean. */
  async function reset() {
    await db.execute(
      'truncate users, contact_messages, stripe_events, sms_messages, audit_log, page_views, analytics_events, analytics_daily restart identity cascade',
    );
  }

  return { ...base, db, pool, reset };
}
