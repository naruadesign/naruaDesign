import { DEACTIVATION_MONTHS, TRIAL_DAYS } from '@narua/shared';
import type { Env } from '../../config/env';
import type { ActionLog } from '../../lib/actionLog';
import type { Logger } from '../../logger';
import { HttpError } from '../../middleware/errors';
import type { AdminRepository } from '../admin/admin.repository';
import type { SessionsRepository } from '../auth/sessions.repository';
import type { BillingRepository } from '../billing/billing.repository';
import type { Notifier } from '../notifications/notifier';
import type { User } from '../users/users.repository';
import { trialMessages } from './trial.emails';
import type { TrialsRepository } from './trial.repository';

const DAY = 24 * 60 * 60 * 1000;
/** How long before the deactivation date the warning email goes out. */
const WARNING_DAYS = 7;

interface TrialServiceDeps {
  env: Env;
  logger: Logger;
  trials: TrialsRepository;
  billing: BillingRepository;
  admin: AdminRepository;
  sessions: SessionsRepository;
  notify: Notifier;
  /** The activity log (optional). */
  log?: ActionLog;
}

export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/** The in-app 7-day free trial: starting it, ending it early, and the deactivation that follows. */
export function createTrialService({
  env,
  logger,
  trials,
  billing,
  admin,
  sessions,
  notify,
  log,
}: TrialServiceDeps) {
  const note = (action: string, details: Record<string, unknown>) =>
    log?.log('info', 'trial.service.ts', action, details);
  const dashboardUrl = `${env.APP_URL}/dashboard`;
  const plansUrl = `${env.APP_URL}/plans`;
  const everSubscribed = async (userId: string) => (await billing.listForUser(userId)).length > 0;

  return {
    /** Starts the one free trial an account gets. No card, no Stripe. */
    async start(user: User): Promise<void> {
      if ((await trials.find(user.id)) || (await everSubscribed(user.id))) {
        throw new HttpError(409, 'You have already used your free trial.');
      }
      const now = new Date();
      const endsAt = new Date(now.getTime() + TRIAL_DAYS * DAY);
      await trials.create({
        userId: user.id,
        endsAt,
        deactivateAt: addMonths(endsAt, DEACTIVATION_MONTHS),
      });
      await notify.user(user, trialMessages.started(endsAt, dashboardUrl));
    },

    /** Ends the trial right now ("No" on the dashboard). Tasks are kept. */
    async cancel(user: User): Promise<void> {
      const trial = await trials.find(user.id);
      const now = new Date();
      if (!trial || trial.cancelledAt || trial.endsAt <= now) {
        throw new HttpError(400, 'You have no active free trial.');
      }
      const deactivateAt = addMonths(now, DEACTIVATION_MONTHS);
      await trials.cancel(user.id, now, deactivateAt);
      await trials.markEndNotified(user.id, now);
      if (!(await everSubscribed(user.id))) {
        await notify.user(user, trialMessages.ended(deactivateAt, plansUrl));
      }
    },

    /** A fresh 3 months after an admin reactivates an account. */
    async restartCountdown(userId: string): Promise<void> {
      if (await trials.find(userId)) {
        await trials.resetDeadline(userId, addMonths(new Date(), DEACTIVATION_MONTHS));
      }
    },

    /**
     * Run regularly: emails when a trial ended, warns a week before deactivation, and deactivates
     * accounts that used the trial but never subscribed. Nothing is ever deleted.
     */
    async runMaintenance(now = new Date()): Promise<void> {
      for (const { trial, userId, email } of await trials.listEndedUnnotified(now)) {
        if (!(await everSubscribed(userId))) {
          await notify.user({ email }, trialMessages.ended(trial.deactivateAt, plansUrl));
        }
        await trials.markEndNotified(userId, now);
        note('maintenance: trial ended', { user: `${userId} ${email}` });
      }

      const soon = new Date(now.getTime() + WARNING_DAYS * DAY);
      for (const { trial, userId, email } of await trials.listDueWarning(now, soon)) {
        await notify.user(
          { email },
          trialMessages.deactivationWarning(trial.deactivateAt, plansUrl),
        );
        await trials.markWarned(userId, now);
        note('maintenance: deactivation warning sent', {
          user: `${userId} ${email}`,
          deactivateAt: trial.deactivateAt,
        });
      }

      for (const { userId, email } of await trials.listDueDeactivation(now)) {
        await admin.setDisabled(userId, true, 'trial_expired');
        await sessions.deleteAllForUser(userId);
        await notify.user({ email }, trialMessages.deactivated(env.CONTACT_INBOX));
        logger.info({ userId }, 'Deactivated account: free trial used, no plan chosen');
        note('maintenance: account deactivated', {
          user: `${userId} ${email}`,
          reason: 'trial_expired',
        });
      }
    },
  };
}

export type TrialService = ReturnType<typeof createTrialService>;
