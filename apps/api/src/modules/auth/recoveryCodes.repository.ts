import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { recoveryCodes } from '../../db/schema';

export interface RecoveryCodesRepository {
  /** Replaces all of a user's codes (old ones stop working). */
  replaceForUser(userId: string, codeHashes: string[]): Promise<void>;
  /** Marks a matching unused code as used, atomically. True if one was found. */
  consume(userId: string, codeHash: string): Promise<boolean>;
  countUnused(userId: string): Promise<number>;
}

export function createRecoveryCodesRepository(db: Db): RecoveryCodesRepository {
  return {
    async replaceForUser(userId, codeHashes) {
      await db.transaction(async (tx) => {
        await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
        if (codeHashes.length) {
          await tx
            .insert(recoveryCodes)
            .values(codeHashes.map((codeHash) => ({ userId, codeHash })));
        }
      });
    },
    async consume(userId, codeHash) {
      const rows = await db
        .update(recoveryCodes)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(recoveryCodes.userId, userId),
            eq(recoveryCodes.codeHash, codeHash),
            isNull(recoveryCodes.usedAt),
          ),
        )
        .returning({ id: recoveryCodes.id });
      return rows.length > 0;
    },
    async countUnused(userId) {
      const rows = await db
        .select({ id: recoveryCodes.id })
        .from(recoveryCodes)
        .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
      return rows.length;
    },
  };
}
