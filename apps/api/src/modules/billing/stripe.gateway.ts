import Stripe from 'stripe';

/** The few facts we need about a Stripe subscription. */
export interface SubscriptionSnapshot {
  id: string;
  customerId: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date;
  /** End of the free trial, if the subscription has one. */
  trialEnd: Date | null;
  /** The Price's lookup key, e.g. "pro_monthly". */
  lookupKey: string | null;
  /** What the plan costs per period, in cents (null if Stripe reports none). */
  amountCents: number | null;
  currency: string | null;
}

/** Everything billing needs from Stripe. Tests swap in a fake. */
export interface BillingGateway {
  /** Verifies the Stripe-Signature header and parses the event. Throws if forged. */
  parseWebhook(rawBody: Buffer, signature: string): Stripe.Event;
  getSubscription(id: string): Promise<SubscriptionSnapshot>;
  createPortalSession(customerId: string, returnUrl: string): Promise<string>;
  /** Cancels at the end of the paid period (access continues until then). */
  cancelSubscription(id: string): Promise<void>;
  /** Ids of this person's subscriptions that are still live (active, trialing, past due). */
  listOpenSubscriptionIds(who: { customerId: string; email: string }): Promise<string[]>;
  /** Ends a subscription right away (used when a newer one replaces it). */
  cancelSubscriptionNow(id: string): Promise<void>;
}

export function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}

export function createStripeGateway(secretKey: string, webhookSecret: string): BillingGateway {
  const stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000 });

  return {
    parseWebhook(rawBody, signature) {
      return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    },

    async getSubscription(id) {
      // Always re-read from Stripe: webhooks can arrive out of order, the API is always current.
      const sub = await stripe.subscriptions.retrieve(id);
      const item = sub.items.data[0];
      if (!item) throw new Error(`Subscription ${id} has no items`);
      return {
        id: sub.id,
        customerId: idOf(sub.customer) ?? '',
        status: sub.status,
        cancelAtPeriodEnd: sub.cancel_at_period_end || sub.cancel_at !== null,
        currentPeriodEnd: new Date(item.current_period_end * 1000),
        trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
        lookupKey: item.price.lookup_key,
        amountCents: item.price.unit_amount,
        currency: item.price.currency,
      };
    },

    async listOpenSubscriptionIds({ customerId, email }) {
      // Payment Links can create a fresh Stripe customer for every checkout, so look at every
      // customer with this email as well as the one just linked.
      const customers = await stripe.customers.list({ email, limit: 20 });
      const customerIds = new Set([customerId, ...customers.data.map((c) => c.id)]);
      const open = new Set(['active', 'trialing', 'past_due']);
      const ids: string[] = [];
      for (const customer of customerIds) {
        const subs = await stripe.subscriptions.list({ customer, status: 'all', limit: 20 });
        for (const sub of subs.data) if (open.has(sub.status)) ids.push(sub.id);
      }
      return ids;
    },

    async cancelSubscriptionNow(id) {
      await stripe.subscriptions.cancel(id);
    },

    async cancelSubscription(id) {
      await stripe.subscriptions.update(id, { cancel_at_period_end: true });
    },

    async createPortalSession(customerId, returnUrl) {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
      });
      return session.url;
    },
  };
}
