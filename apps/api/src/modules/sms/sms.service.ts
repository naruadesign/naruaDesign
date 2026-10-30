import type { Env } from '../../config/env';
import type { Logger } from '../../logger';
import type { SmsRepository } from './sms.repository';

/** Anything that can deliver a text message. Tests use a fake. */
export interface SmsProvider {
  send(to: string, body: string): Promise<{ id: string }>;
}

/** Twilio's REST API, called directly (no SDK needed). */
export function createTwilioProvider(env: Env): SmsProvider | null {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from } = env;
  if (!sid || !token || !from) return null;

  return {
    async send(to, body) {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
        body: new URLSearchParams({ To: to, From: from, Body: body }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json()) as { sid?: string; message?: string };
      if (!res.ok || !data.sid)
        throw new Error(`Twilio error ${res.status}: ${data.message ?? ''}`);
      return { id: data.sid };
    },
  };
}

interface SmsServiceDeps {
  env: Env;
  logger: Logger;
  provider: SmsProvider | null;
  repository: SmsRepository;
  /** Called the first time in a month that the budget stops a text. */
  onBudgetReached: () => Promise<void>;
}

function startOfMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Sends texts while staying under SMS_MONTHLY_BUDGET_USD. Never throws: a text that can't be
 * sent is logged and recorded, and the matching email notification still goes out.
 */
export function createSmsService({
  env,
  logger,
  provider,
  repository,
  onBudgetReached,
}: SmsServiceDeps) {
  const maxPerMonth = Math.floor(env.SMS_MONTHLY_BUDGET_USD / env.SMS_COST_PER_MESSAGE_USD);

  return {
    maxPerMonth,

    async send(to: string, body: string, purpose: string): Promise<void> {
      try {
        if (!provider) {
          logger.info({ to, purpose, body }, 'SMS not configured; text logged instead of sent');
          await repository.record({ to, purpose, status: 'skipped_unconfigured' });
          return;
        }

        const since = startOfMonth();
        if ((await repository.countSince('sent', since)) >= maxPerMonth) {
          const firstSkip = (await repository.countSince('skipped_budget', since)) === 0;
          await repository.record({ to, purpose, status: 'skipped_budget' });
          logger.warn({ purpose, maxPerMonth }, 'Monthly SMS budget reached; text skipped');
          if (firstSkip) await onBudgetReached();
          return;
        }

        try {
          const { id } = await provider.send(to, body);
          await repository.record({ to, purpose, status: 'sent', providerId: id });
        } catch (err) {
          logger.error({ err, purpose }, 'SMS failed to send');
          await repository.record({ to, purpose, status: 'failed' });
        }
      } catch (err) {
        logger.error({ err, purpose }, 'SMS bookkeeping failed');
      }
    },
  };
}

export type SmsService = ReturnType<typeof createSmsService>;
