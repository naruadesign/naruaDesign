import type { Env } from '../../config/env';
import type { Logger } from '../../logger';
import type { Mailer, MailMessage } from '../../lib/mailer';
import type { SmsService } from '../sms/sms.service';

interface NotifierDeps {
  env: Env;
  logger: Logger;
  mailer: Mailer;
  sms: SmsService;
}

/**
 * One place for "tell someone something happened". Failures are logged, never thrown:
 * a broken email or SMS provider must not break payments or sign-ins.
 */
export function createNotifier({ env, logger, mailer, sms }: NotifierDeps) {
  async function email(message: MailMessage) {
    try {
      await mailer.send(message);
    } catch (err) {
      logger.error({ err, subject: message.subject }, 'Notification email failed');
    }
  }

  return {
    email,

    /** Email (and optionally a text) to a customer. */
    async user(
      to: { email: string; phoneE164?: string | null },
      message: Omit<MailMessage, 'to'>,
      text?: { body: string; purpose: string },
    ) {
      await email({ ...message, to: to.email });
      if (text && to.phoneE164) await sms.send(to.phoneE164, text.body, text.purpose);
    },

    /** Email (and optionally a text) to the business owner. */
    async owner(message: Omit<MailMessage, 'to'>, text?: { body: string; purpose: string }) {
      await email({ ...message, to: env.OWNER_EMAIL });
      if (text && env.OWNER_PHONE) await sms.send(env.OWNER_PHONE, text.body, text.purpose);
    },
  };
}

export type Notifier = ReturnType<typeof createNotifier>;
