import {
  changeEmailSchema,
  changePasswordSchema,
  deleteAccountSchema,
  updateProfileSchema,
  type PublicSession,
} from '@narua/shared';
import type { PasswordHasher } from '../../lib/password';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import { authEmails } from '../auth/auth.emails';
import { toPublicUser, type AuthService } from '../auth/auth.service';
import type { AuthContext } from '../auth/session';
import type { SessionsRepository } from '../auth/sessions.repository';
import type { User, UsersRepository } from '../users/users.repository';

interface AccountServiceDeps {
  auth: AuthService;
  hasher: PasswordHasher;
  users: UsersRepository;
  sessions: SessionsRepository;
  /** Paying customers must cancel first, so nobody keeps being charged for a deleted account. */
  hasRenewingSubscription: (userId: string) => Promise<boolean>;
}

export function createAccountService({
  auth,
  hasher,
  users,
  sessions,
  hasRenewingSubscription,
}: AccountServiceDeps) {
  /** Sensitive changes require the current password, even when already signed in. */
  async function assertPassword(user: User, password: string, field: string) {
    if (!(await hasher.verify(user.passwordHash, password))) {
      throw new HttpError(400, 'Your password is incorrect.', {
        [field]: 'Your password is incorrect.',
      });
    }
  }

  async function listSessions({ user, session }: AuthContext): Promise<PublicSession[]> {
    const rows = await sessions.listForUser(user.id);
    return rows.map((s) => ({
      id: s.id,
      current: s.id === session.id,
      remember: s.remember,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
    }));
  }

  return {
    listSessions,

    async updateProfile(user: User, input: unknown) {
      const { phoneCountry, phoneE164 } = validate(updateProfileSchema, input);
      const owner = await users.findByPhone(phoneE164);
      if (owner && owner.id !== user.id) {
        const message = 'This phone number is already linked to another account.';
        throw new HttpError(409, message, { phone: message });
      }
      await users.updatePhone(user.id, phoneCountry, phoneE164);
      const updated = await users.findById(user.id);
      if (!updated) throw new HttpError(404, 'Account not found.');
      return toPublicUser(updated);
    },

    /** Changes the password and signs out every OTHER device. */
    async changePassword({ user, session }: AuthContext, input: unknown) {
      const { currentPassword, newPassword } = validate(changePasswordSchema, input);
      await assertPassword(user, currentPassword, 'currentPassword');
      await users.updatePassword(user.id, await hasher.hash(newPassword));
      await sessions.deleteAllForUser(user.id, session.id);
      await auth.send(authEmails.passwordChanged(user.email, auth.url('/forgot-password')));
    },

    /** Emails a confirmation link to the new address and a heads-up to the current one. */
    async requestEmailChange(user: User, input: unknown) {
      const { newEmail, password } = validate(changeEmailSchema, input);
      await assertPassword(user, password, 'password');
      if (newEmail === user.email) {
        throw new HttpError(400, 'That is already your email address.', {
          newEmail: 'That is already your email address.',
        });
      }
      // If the address is taken we still respond normally, so this can't be used to probe emails.
      if (await users.findByEmail(newEmail)) return;

      const token = await auth.issueToken(user.id, 'change_email', newEmail);
      await auth.send(
        authEmails.confirmEmailChange(newEmail, auth.url('/confirm-email-change', token)),
      );
      await auth.send(authEmails.emailChangeRequested(user.email, newEmail));
    },

    async revokeSession(user: User, sessionId: string) {
      if (!(await sessions.deleteForUser(user.id, sessionId))) {
        throw new HttpError(404, 'Session not found.');
      }
    },

    async revokeOtherSessions({ user, session }: AuthContext) {
      await sessions.deleteAllForUser(user.id, session.id);
    },

    /** Everything we hold about the user, in a portable format (GDPR data portability). */
    async exportData(auth: AuthContext) {
      return {
        exportedAt: new Date().toISOString(),
        account: {
          ...toPublicUser(auth.user),
          termsVersion: auth.user.termsVersion,
          termsAcceptedAt: auth.user.termsAcceptedAt.toISOString(),
        },
        sessions: await listSessions(auth),
      };
    },

    /** Permanently deletes the account; sessions and tokens go with it (ON DELETE CASCADE). */
    async deleteAccount(user: User, input: unknown) {
      const { password } = validate(deleteAccountSchema, input);
      await assertPassword(user, password, 'password');
      if (await hasRenewingSubscription(user.id)) {
        throw new HttpError(
          409,
          'Please cancel your subscription first (Dashboard → Manage billing). You can delete your account once it is cancelled.',
        );
      }
      await users.delete(user.id);
      await auth.send(authEmails.accountDeleted(user.email));
    },
  };
}

export type AccountService = ReturnType<typeof createAccountService>;
