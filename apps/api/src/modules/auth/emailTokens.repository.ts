import { and, eq, gt, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { emailTokens, type EmailTokenPurpose, type EmailTokenRow } from '../../db/schema';

export type EmailToken = EmailTokenRow;
export type { EmailTokenPurpose };

export interface NewEmailToken {
  userId: string;
  tokenHash: string;
  purpose: EmailTokenPurpose;
  newEmail?: string | null;
  expiresAt: Date;
}

export interface EmailTokensRepository {
  create(token: NewEmailToken): Promise<void>;
  /**
   * Marks the token used and returns it, in ONE atomic statement, only if it exists,
   * matches the purpose, is unused and unexpired. A link can never be used twice.
   */
  consume(tokenHash: string, purpose: EmailTokenPurpose, now: Date): Promise<EmailToken | null>;
  /** Invalidates outstanding tokens, e.g. older reset links once a new one is sent. */
  invalidateForUser(userId: string, purpose: EmailTokenPurpose): Promise<void>;
  deleteStale(now: Date): Promise<number>;
}

export function createEmailTokensRepository(db: Db): EmailTokensRepository {
  return {
    async create(token) {
      await db.insert(emailTokens).values(token);
    },
    async consume(tokenHash, purpose, now) {
      const [row] = await db
        .update(emailTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(emailTokens.tokenHash, tokenHash),
            eq(emailTokens.purpose, purpose),
            isNull(emailTokens.usedAt),
            gt(emailTokens.expiresAt, now),
          ),
        )
        .returning();
      return row ?? null;
    },
    async invalidateForUser(userId, purpose) {
      await db
        .update(emailTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(emailTokens.userId, userId),
            eq(emailTokens.purpose, purpose),
            isNull(emailTokens.usedAt),
          ),
        );
    },
    async deleteStale(now) {
      const rows = await db
        .delete(emailTokens)
        .where(or(lt(emailTokens.expiresAt, now), isNotNull(emailTokens.usedAt)))
        .returning({ id: emailTokens.id });
      return rows.length;
    },
  };
}
