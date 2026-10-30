import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { stripeEvents, subscriptions, type SubscriptionRow } from '../../db/schema';

export type Subscription = SubscriptionRow;
/** firstPaidAt is never overwritten by a sync; it is only set by markFirstPaid. */
export type SubscriptionUpsert = Omit<
  Subscription,
  'id' | 'createdAt' | 'updatedAt' | 'firstPaidAt'
>;

export interface BillingRepository {
  findByStripeId(stripeSubscriptionId: string): Promise<Subscription | null>;
  /** Newest first. */
  listForUser(userId: string): Promise<Subscription[]>;
  upsert(row: SubscriptionUpsert): Promise<Subscription>;
  /** Records the first real payment (no-op if already recorded). */
  markFirstPaid(stripeSubscriptionId: string, paidAt: Date): Promise<void>;
  isEventProcessed(eventId: string): Promise<boolean>;
  markEventProcessed(eventId: string, type: string): Promise<void>;
}

export function createBillingRepository(db: Db): BillingRepository {
  return {
    async findByStripeId(id) {
      const [row] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.stripeSubscriptionId, id));
      return row ?? null;
    },
    listForUser: (userId) =>
      db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, userId))
        .orderBy(desc(subscriptions.updatedAt)),
    async upsert(row) {
      const [saved] = await db
        .insert(subscriptions)
        .values(row)
        .onConflictDoUpdate({ target: subscriptions.stripeSubscriptionId, set: row })
        .returning();
      if (!saved) throw new Error('Upsert returned no row');
      return saved;
    },
    async markFirstPaid(id, paidAt) {
      await db
        .update(subscriptions)
        .set({ firstPaidAt: paidAt })
        .where(and(eq(subscriptions.stripeSubscriptionId, id), isNull(subscriptions.firstPaidAt)));
    },
    async isEventProcessed(eventId) {
      const [row] = await db
        .select({ id: stripeEvents.id })
        .from(stripeEvents)
        .where(eq(stripeEvents.id, eventId));
      return Boolean(row);
    },
    async markEventProcessed(eventId, type) {
      await db.insert(stripeEvents).values({ id: eventId, type }).onConflictDoNothing();
    },
  };
}
