import { and, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { freeTrials, subscriptions, users, type FreeTrialRow } from '../../db/schema';

export type FreeTrial = FreeTrialRow;
export interface TrialWithUser {
  trial: FreeTrial;
  userId: string;
  email: string;
}

export interface TrialsRepository {
  find(userId: string): Promise<FreeTrial | null>;
  create(input: { userId: string; endsAt: Date; deactivateAt: Date }): Promise<FreeTrial>;
  /** Ends the trial now and sets when an account that never subscribes gets deactivated. */
  cancel(userId: string, now: Date, deactivateAt: Date): Promise<void>;
  /** Trials that have ended and whose "trial ended" email is still to be sent. */
  listEndedUnnotified(now: Date): Promise<TrialWithUser[]>;
  /** Never-subscribed, active accounts whose deactivation falls within the warning window. */
  listDueWarning(now: Date, soon: Date): Promise<TrialWithUser[]>;
  /** Never-subscribed, active accounts whose deactivation date has passed. */
  listDueDeactivation(now: Date): Promise<TrialWithUser[]>;
  markEndNotified(userId: string, at: Date): Promise<void>;
  markWarned(userId: string, at: Date): Promise<void>;
  /** Starts a fresh countdown (used when an admin reactivates the account). */
  resetDeadline(userId: string, deactivateAt: Date): Promise<void>;
}

export function createTrialsRepository(db: Db): TrialsRepository {
  const neverSubscribed = sql`not exists (select 1 from ${subscriptions} where ${subscriptions.userId} = ${freeTrials.userId})`;
  const withUser = async (where: ReturnType<typeof and>) =>
    (
      await db
        .select({ trial: freeTrials, userId: users.id, email: users.email })
        .from(freeTrials)
        .innerJoin(users, eq(users.id, freeTrials.userId))
        .where(where)
    ).map((r) => ({ trial: r.trial, userId: r.userId, email: r.email }));

  return {
    async find(userId) {
      const [row] = await db.select().from(freeTrials).where(eq(freeTrials.userId, userId));
      return row ?? null;
    },
    async create(input) {
      const [row] = await db.insert(freeTrials).values(input).returning();
      if (!row) throw new Error('Insert returned no row');
      return row;
    },
    async cancel(userId, now, deactivateAt) {
      await db
        .update(freeTrials)
        .set({ cancelledAt: now, endsAt: now, deactivateAt })
        .where(eq(freeTrials.userId, userId));
    },
    listEndedUnnotified: (now) =>
      withUser(and(lte(freeTrials.endsAt, now), isNull(freeTrials.endNotifiedAt))),
    listDueWarning: (now, soon) =>
      withUser(
        and(
          gt(freeTrials.deactivateAt, now),
          lte(freeTrials.deactivateAt, soon),
          isNull(freeTrials.warnedAt),
          isNull(users.disabledAt),
          neverSubscribed,
        ),
      ),
    listDueDeactivation: (now) =>
      withUser(and(lte(freeTrials.deactivateAt, now), isNull(users.disabledAt), neverSubscribed)),
    async markEndNotified(userId, at) {
      await db.update(freeTrials).set({ endNotifiedAt: at }).where(eq(freeTrials.userId, userId));
    },
    async markWarned(userId, at) {
      await db.update(freeTrials).set({ warnedAt: at }).where(eq(freeTrials.userId, userId));
    },
    async resetDeadline(userId, deactivateAt) {
      await db
        .update(freeTrials)
        .set({ deactivateAt, warnedAt: null })
        .where(and(eq(freeTrials.userId, userId), isNotNull(freeTrials.userId)));
    },
  };
}
