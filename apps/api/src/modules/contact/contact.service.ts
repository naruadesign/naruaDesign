import { contactRequestSchema } from '@narua/shared';
import type { Env } from '../../config/env';
import type { Logger } from '../../logger';
import { hmac } from '../../lib/crypto';
import type { Mailer } from '../../lib/mailer';
import type { CaptchaVerifier } from '../../lib/turnstile';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import { contactNotification } from './contact.email';
import type { ContactRepository } from './contact.repository';

interface ContactServiceDeps {
  env: Env;
  logger: Logger;
  mailer: Mailer;
  captcha: CaptchaVerifier;
  repository: ContactRepository;
}

export function createContactService({
  env,
  logger,
  mailer,
  captcha,
  repository,
}: ContactServiceDeps) {
  return {
    /** Validates, stores and forwards a contact message. Throws HttpError on bad input. */
    async submit(input: unknown, ip: string | undefined): Promise<void> {
      const { website, turnstileToken, ...data } = validate(contactRequestSchema, input);

      // Bots fill the hidden field. Pretend it worked so they don't adapt, but do nothing.
      if (website) {
        logger.info('Contact form honeypot triggered');
        return;
      }

      if (!(await captcha.verify(turnstileToken, ip))) {
        throw new HttpError(400, 'Verification failed. Please try again.');
      }

      // Save first: even if email delivery fails, the message is never lost.
      const { id } = await repository.create({
        ...data,
        preferredAt: new Date(data.preferredAt),
        ipHash: ip ? hmac(env.APP_SECRET, ip) : null,
      });

      try {
        await mailer.send(contactNotification(data, env.CONTACT_INBOX));
        await repository.markEmailSent(id);
      } catch (err) {
        // The visitor still gets a success message; the admin inbox will show it as unsent.
        logger.error({ err, contactMessageId: id }, 'Contact email failed to send');
      }
    },
  };
}

export type ContactService = ReturnType<typeof createContactService>;
