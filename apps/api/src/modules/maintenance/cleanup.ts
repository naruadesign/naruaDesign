import type { ActionLog } from '../../lib/actionLog';
import type { Logger } from '../../logger';
import type { EmailTokensRepository } from '../auth/emailTokens.repository';
import type { SessionsRepository } from '../auth/sessions.repository';
import type { UsersRepository } from '../users/users.repository';

const DAY = 24 * 60 * 60 * 1000;
/** Accounts that never clicked their activation link are removed after this long. */
const UNVERIFIED_ACCOUNT_TTL = 7 * DAY;

interface CleanupDeps {
  logger: Logger;
  users: UsersRepository;
  sessions: SessionsRepository;
  tokens: EmailTokensRepository;
  /** The activity log (optional). */
  actionLog?: ActionLog;
  /** Rolls old site-analytics rows into daily summaries and deletes them (optional). */
  purgeAnalytics?: () => Promise<{ views: number; events: number }>;
}

/** Deletes expired sessions, used/expired email links, and abandoned sign-ups. */
export async function runCleanup({
  logger,
  users,
  sessions,
  tokens,
  actionLog,
  purgeAnalytics,
}: CleanupDeps) {
  const now = new Date();
  const removed = {
    sessions: await sessions.deleteExpired(now),
    tokens: await tokens.deleteStale(now),
    unverifiedUsers: await users.deleteUnverifiedCreatedBefore(
      new Date(now.getTime() - UNVERIFIED_ACCOUNT_TTL),
    ),
    analyticsRows: purgeAnalytics ? await purgeAnalytics().then((r) => r.views + r.events) : 0,
  };
  logger.info({ removed }, 'Cleanup finished');
  actionLog?.log('info', 'cleanup.ts', 'finished', removed);
}

/** Runs cleanup now and then every hour. Returns a function that stops it. */
export function scheduleCleanup(deps: CleanupDeps) {
  const run = () => runCleanup(deps).catch((err) => deps.logger.error({ err }, 'Cleanup failed'));
  void run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
