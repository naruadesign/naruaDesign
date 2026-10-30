import { randomBytes } from 'node:crypto';
import { isAdminRole, twoFactorCodeSchema, type TwoFactorSetup } from '@narua/shared';
import { hashToken } from '../../lib/crypto';
import type { Encryptor } from '../../lib/encryption';
import { createTotpSecret, verifyTotp } from '../../lib/totp';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import type { User, UsersRepository } from '../users/users.repository';
import type { RecoveryCodesRepository } from './recoveryCodes.repository';
import type { AuthContext } from './session';
import type { SessionsRepository } from './sessions.repository';

const RECOVERY_CODE_COUNT = 10;
const WRONG_CODE = 'That code is not valid. Please try again.';

interface TwoFactorDeps {
  users: UsersRepository;
  sessions: SessionsRepository;
  recovery: RecoveryCodesRepository;
  encryptor: Encryptor;
}

/** "k3m9-x2pq": easy to read out and type, ~41 bits of randomness each. */
function newRecoveryCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (0/o, 1/l/i)
  const bytes = randomBytes(8);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Authenticator-app two-factor sign-in. Required for admins, not offered to clients. */
export function createTwoFactorService({ users, sessions, recovery, encryptor }: TwoFactorDeps) {
  async function issueRecoveryCodes(userId: string): Promise<string[]> {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
    await recovery.replaceForUser(userId, codes.map(hashToken));
    return codes;
  }

  /** Accepts a current authenticator code or an unused recovery code. */
  async function checkCode(user: User, code: string): Promise<boolean> {
    if (/^\d{6}$/.test(code)) {
      if (!user.totpSecretEncrypted) return false;
      const secret = encryptor.decrypt(user.totpSecretEncrypted);
      const step = verifyTotp(secret, code, user.totpLastStep);
      if (step === null) return false;
      await users.setTotpLastStep(user.id, step);
      return true;
    }
    return recovery.consume(user.id, hashToken(code));
  }

  return {
    async status(user: User) {
      return {
        enabled: user.totpEnabledAt !== null,
        recoveryCodesLeft: user.totpEnabledAt ? await recovery.countUnused(user.id) : 0,
      };
    },

    /** Step 1 of setup: a new secret to scan. Not active until confirmed with a code. */
    async beginSetup(user: User): Promise<TwoFactorSetup> {
      if (!isAdminRole(user.role)) throw new HttpError(403, 'Two-factor sign-in is for admins.');
      if (user.totpEnabledAt) throw new HttpError(409, 'Two-factor sign-in is already on.');
      const setup = await createTotpSecret(user.email);
      await users.setTotpSecret(user.id, encryptor.encrypt(setup.secret));
      return setup;
    },

    /** Step 2: the first code from the app proves it's set up correctly. Returns recovery codes. */
    async enable({ user, session }: AuthContext, input: unknown): Promise<string[]> {
      const { code } = validate(twoFactorCodeSchema, input);
      if (user.totpEnabledAt) throw new HttpError(409, 'Two-factor sign-in is already on.');
      if (!user.totpSecretEncrypted || !/^\d{6}$/.test(code)) throw new HttpError(400, WRONG_CODE);

      const secret = encryptor.decrypt(user.totpSecretEncrypted);
      const step = verifyTotp(secret, code, null);
      if (step === null) throw new HttpError(400, WRONG_CODE, { code: WRONG_CODE });

      await users.enableTotp(user.id, step);
      await sessions.markTwoFactorVerified(session.id);
      return issueRecoveryCodes(user.id);
    },

    /** Completes sign-in for a session waiting on its second factor. */
    async verifySignIn(pending: AuthContext, input: unknown): Promise<User> {
      const { code } = validate(twoFactorCodeSchema, input);
      if (!(await checkCode(pending.user, code))) {
        throw new HttpError(400, WRONG_CODE, { code: WRONG_CODE });
      }
      await sessions.markTwoFactorVerified(pending.session.id);
      return pending.user;
    },

    /** New set of recovery codes (old ones stop working). Needs a current code. */
    async regenerateRecoveryCodes({ user }: AuthContext, input: unknown): Promise<string[]> {
      const { code } = validate(twoFactorCodeSchema, input);
      if (!user.totpEnabledAt || !(await checkCode(user, code))) {
        throw new HttpError(400, WRONG_CODE, { code: WRONG_CODE });
      }
      return issueRecoveryCodes(user.id);
    },

    /** Owner action when an admin loses their phone: clears 2FA and signs them out everywhere. */
    async reset(userId: string) {
      await users.setTotpSecret(userId, null);
      await recovery.replaceForUser(userId, []);
      await sessions.deleteAllForUser(userId);
    },
  };
}

export type TwoFactorService = ReturnType<typeof createTwoFactorService>;
