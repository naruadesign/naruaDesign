import { and, eq, isNull, lt } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { users, type UserRow } from '../../db/schema';

export type User = UserRow;

export interface NewUser {
  email: string;
  phoneCountry: string;
  phoneE164: string;
  passwordHash: string;
  termsVersion: string;
}

export interface UsersRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  findByPhone(phoneE164: string): Promise<User | null>;
  findByStripeCustomerId(customerId: string): Promise<User | null>;
  setStripeCustomerId(id: string, customerId: string): Promise<void>;
  /** Throws a unique-violation error if the email or phone is already taken. */
  create(user: NewUser): Promise<User>;
  markEmailVerified(id: string): Promise<void>;
  updatePassword(id: string, passwordHash: string): Promise<void>;
  updateEmail(id: string, email: string): Promise<void>;
  updatePhone(id: string, phoneCountry: string, phoneE164: string): Promise<void>;
  /** Stores a new (not yet confirmed) authenticator secret, or clears 2FA when null. */
  setTotpSecret(id: string, encrypted: string | null): Promise<void>;
  enableTotp(id: string, step: number): Promise<void>;
  setTotpLastStep(id: string, step: number): Promise<void>;
  delete(id: string): Promise<void>;
  /** Removes accounts that never activated. Returns how many were deleted. */
  deleteUnverifiedCreatedBefore(date: Date): Promise<number>;
}

export function createUsersRepository(db: Db): UsersRepository {
  const first = async (rows: Promise<User[]>) => (await rows)[0] ?? null;

  return {
    findById: (id) => first(db.select().from(users).where(eq(users.id, id))),
    findByEmail: (email) => first(db.select().from(users).where(eq(users.email, email))),
    findByPhone: (phoneE164) =>
      first(db.select().from(users).where(eq(users.phoneE164, phoneE164))),
    findByStripeCustomerId: (customerId) =>
      first(db.select().from(users).where(eq(users.stripeCustomerId, customerId))),
    async setStripeCustomerId(id, customerId) {
      await db.update(users).set({ stripeCustomerId: customerId }).where(eq(users.id, id));
    },
    async create(user) {
      const [row] = await db.insert(users).values(user).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },
    async markEmailVerified(id) {
      await db
        .update(users)
        .set({ emailVerifiedAt: new Date() })
        .where(and(eq(users.id, id), isNull(users.emailVerifiedAt)));
    },
    async updatePassword(id, passwordHash) {
      await db.update(users).set({ passwordHash }).where(eq(users.id, id));
    },
    async updateEmail(id, email) {
      await db.update(users).set({ email }).where(eq(users.id, id));
    },
    async updatePhone(id, phoneCountry, phoneE164) {
      await db.update(users).set({ phoneCountry, phoneE164 }).where(eq(users.id, id));
    },
    async setTotpSecret(id, encrypted) {
      await db
        .update(users)
        .set({ totpSecretEncrypted: encrypted, totpEnabledAt: null, totpLastStep: null })
        .where(eq(users.id, id));
    },
    async enableTotp(id, step) {
      await db
        .update(users)
        .set({ totpEnabledAt: new Date(), totpLastStep: step })
        .where(eq(users.id, id));
    },
    async setTotpLastStep(id, step) {
      await db.update(users).set({ totpLastStep: step }).where(eq(users.id, id));
    },
    async delete(id) {
      await db.delete(users).where(eq(users.id, id));
    },
    async deleteUnverifiedCreatedBefore(date) {
      const rows = await db
        .delete(users)
        .where(and(isNull(users.emailVerifiedAt), lt(users.createdAt, date)))
        .returning({ id: users.id });
      return rows.length;
    },
  };
}
