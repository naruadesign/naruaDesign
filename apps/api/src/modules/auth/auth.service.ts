import {
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  TERMS_VERSION,
  tokenOnlySchema,
  type PublicUser,
} from '@narua/shared';
import type { Env } from '../../config/env';
import { isUniqueViolation } from '../../db/errors';
import { hashToken, randomToken } from '../../lib/crypto';
import type { Mailer, MailMessage } from '../../lib/mailer';
import { verifyAgainstDummy, type PasswordHasher } from '../../lib/password';
import type { Logger } from '../../logger';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import type { User, UsersRepository } from '../users/users.repository';
import { authEmails } from './auth.emails';
import type { EmailTokenPurpose, EmailTokensRepository } from './emailTokens.repository';
import type { SessionsRepository } from './sessions.repository';

const HOUR = 60 * 60 * 1000;
const TOKEN_TTL: Record<EmailTokenPurpose, number> = {
  verify_email: 24 * HOUR,
  reset_password: 1 * HOUR,
  change_email: 24 * HOUR,
};

const INVALID_LINK = 'This link is invalid or has expired. Please request a new one.';

export interface AuthServiceDeps {
  env: Env;
  logger: Logger;
  mailer: Mailer;
  hasher: PasswordHasher;
  users: UsersRepository;
  sessions: SessionsRepository;
  tokens: EmailTokensRepository;
}

/** The only shape of a user that ever leaves the API. */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    phoneCountry: user.phoneCountry,
    phoneE164: user.phoneE164,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
    twoFactorEnabled: user.totpEnabledAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function createAuthService(deps: AuthServiceDeps) {
  const { env, logger, mailer, hasher, users, sessions, tokens } = deps;
  const url = (path: string, token?: string) =>
    `${env.APP_URL}${path}${token ? `?token=${encodeURIComponent(token)}` : ''}`;

  /** Email failures are logged, never shown: responses must not reveal which emails exist. */
  async function send(message: MailMessage) {
    try {
      await mailer.send(message);
    } catch (err) {
      logger.error({ err, subject: message.subject }, 'Account email failed to send');
    }
  }

  /** Creates a single-use link token. Older unused tokens of the same kind stop working. */
  async function issueToken(userId: string, purpose: EmailTokenPurpose, newEmail?: string) {
    await tokens.invalidateForUser(userId, purpose);
    const token = randomToken();
    await tokens.create({
      userId,
      purpose,
      newEmail: newEmail ?? null,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + TOKEN_TTL[purpose]),
    });
    return token;
  }

  async function consumeToken(token: string, purpose: EmailTokenPurpose) {
    const record = await tokens.consume(hashToken(token), purpose, new Date());
    if (!record) throw new HttpError(400, INVALID_LINK);
    return record;
  }

  async function sendVerification(user: User) {
    const token = await issueToken(user.id, 'verify_email');
    await send(authEmails.verifyEmail(user.email, url('/verify-email', token)));
  }

  return {
    toPublicUser,

    /**
     * Creates an unverified account and emails an activation link.
     * The response is identical whether or not the email is already registered.
     */
    async register(input: unknown): Promise<void> {
      const data = validate(registerSchema, input);

      const existing = await users.findByEmail(data.email);
      if (existing) {
        if (existing.emailVerifiedAt) {
          await send(
            authEmails.alreadyRegistered(existing.email, url('/login'), url('/forgot-password')),
          );
        } else {
          await sendVerification(existing);
        }
        return;
      }

      // Phone numbers must be unique. Telling the user is a deliberate trade-off (they need to
      // know why sign-up failed); rate limiting keeps this from being used to scan numbers.
      const phoneTaken = 'This phone number is already linked to another account.';
      if (await users.findByPhone(data.phoneE164)) {
        throw new HttpError(409, phoneTaken, { phone: phoneTaken });
      }

      let user: User;
      try {
        user = await users.create({
          email: data.email,
          phoneCountry: data.phoneCountry,
          phoneE164: data.phoneE164,
          passwordHash: await hasher.hash(data.password),
          termsVersion: TERMS_VERSION,
        });
      } catch (err) {
        // Two sign-ups racing for the same email/phone: let the database decide.
        if (isUniqueViolation(err, 'users_phone_e164_unique')) {
          throw new HttpError(409, phoneTaken, { phone: phoneTaken });
        }
        if (isUniqueViolation(err)) return;
        throw err;
      }

      await sendVerification(user);
    },

    async verifyEmail(input: unknown): Promise<void> {
      const { token } = validate(tokenOnlySchema, input);
      const record = await consumeToken(token, 'verify_email');
      const user = await users.findById(record.userId);
      if (!user) throw new HttpError(400, INVALID_LINK);
      if (!user.emailVerifiedAt) {
        await users.markEmailVerified(user.id);
        await send(authEmails.welcome(user.email, url('/dashboard')));
      }
    },

    async resendVerification(input: unknown): Promise<void> {
      const { email } = validate(emailOnlySchema, input);
      const user = await users.findByEmail(email);
      if (user && !user.emailVerifiedAt) await sendVerification(user);
    },

    /** Checks credentials. Throws the same message for unknown email and wrong password. */
    async authenticate(input: unknown): Promise<{ user: User; remember: boolean }> {
      const { email, password, remember } = validate(loginSchema, input);
      const user = await users.findByEmail(email);

      const valid = user
        ? await hasher.verify(user.passwordHash, password)
        : await verifyAgainstDummy(hasher, password);
      if (!user || !valid) throw new HttpError(401, 'Email or password is incorrect.');

      if (user.disabledAt) {
        throw new HttpError(403, `This account has been disabled. Contact ${env.CONTACT_INBOX}.`);
      }
      if (!user.emailVerifiedAt) {
        throw new HttpError(
          403,
          'Please activate your account using the link we emailed you.',
          undefined,
          'EMAIL_NOT_VERIFIED',
        );
      }

      // Transparently upgrade old hashes when the hashing settings get stronger.
      if (hasher.needsRehash(user.passwordHash)) {
        await users.updatePassword(user.id, await hasher.hash(password));
      }
      return { user, remember };
    },

    /** Always "succeeds" so the response never reveals whether an email is registered. */
    async forgotPassword(input: unknown): Promise<void> {
      const { email } = validate(emailOnlySchema, input);
      const user = await users.findByEmail(email);
      if (!user || user.disabledAt) return;
      const token = await issueToken(user.id, 'reset_password');
      await send(authEmails.resetPassword(user.email, url('/reset-password', token)));
    },

    /** Sets a new password and signs out every device. */
    async resetPassword(input: unknown): Promise<void> {
      const { token, password } = validate(resetPasswordSchema, input);
      const record = await consumeToken(token, 'reset_password');
      const user = await users.findById(record.userId);
      if (!user) throw new HttpError(400, INVALID_LINK);

      await users.updatePassword(user.id, await hasher.hash(password));
      // Opening the emailed link proves they own the address.
      if (!user.emailVerifiedAt) await users.markEmailVerified(user.id);
      await sessions.deleteAllForUser(user.id);
      await send(authEmails.passwordChanged(user.email, url('/forgot-password')));
    },

    async confirmEmailChange(input: unknown): Promise<void> {
      const { token } = validate(tokenOnlySchema, input);
      const record = await consumeToken(token, 'change_email');
      if (!record.newEmail) throw new HttpError(400, INVALID_LINK);
      try {
        await users.updateEmail(record.userId, record.newEmail);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new HttpError(409, 'That email address is now used by another account.');
        }
        throw err;
      }
    },

    /** Used by the account service for email changes. */
    issueToken,
    send,
    url,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
