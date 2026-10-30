import { and, desc, eq, lt, ne } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { sessions, type SessionRow } from '../../db/schema';

export type Session = SessionRow;

export interface NewSession {
  userId: string;
  tokenHash: string;
  remember: boolean;
  userAgent: string | null;
  ipHash: string | null;
  expiresAt: Date;
  twoFactorVerified?: boolean;
}

export interface SessionsRepository {
  create(session: NewSession): Promise<Session>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  /** Slides the expiry forward on activity. */
  touch(id: string, expiresAt: Date): Promise<void>;
  markTwoFactorVerified(id: string): Promise<void>;
  listForUser(userId: string): Promise<Session[]>;
  /** Deletes one session, but only if it belongs to the user. */
  deleteForUser(userId: string, id: string): Promise<boolean>;
  /** Signs the user out everywhere, optionally keeping one session (the current one). */
  deleteAllForUser(userId: string, exceptId?: string): Promise<void>;
  deleteById(id: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

export function createSessionsRepository(db: Db): SessionsRepository {
  return {
    async create(session) {
      const [row] = await db.insert(sessions).values(session).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },
    async findByTokenHash(tokenHash) {
      const [row] = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash));
      return row ?? null;
    },
    async touch(id, expiresAt) {
      await db
        .update(sessions)
        .set({ expiresAt, lastSeenAt: new Date() })
        .where(eq(sessions.id, id));
    },
    async markTwoFactorVerified(id) {
      await db.update(sessions).set({ twoFactorVerified: true }).where(eq(sessions.id, id));
    },
    listForUser: (userId) =>
      db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.lastSeenAt)),
    async deleteForUser(userId, id) {
      const rows = await db
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), eq(sessions.id, id)))
        .returning({ id: sessions.id });
      return rows.length > 0;
    },
    async deleteAllForUser(userId, exceptId) {
      await db
        .delete(sessions)
        .where(
          exceptId
            ? and(eq(sessions.userId, userId), ne(sessions.id, exceptId))
            : eq(sessions.userId, userId),
        );
    },
    async deleteById(id) {
      await db.delete(sessions).where(eq(sessions.id, id));
    },
    async deleteExpired(now) {
      const rows = await db
        .delete(sessions)
        .where(lt(sessions.expiresAt, now))
        .returning({ id: sessions.id });
      return rows.length;
    },
  };
}
