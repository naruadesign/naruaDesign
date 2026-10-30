import {
  checkoutSchema,
  hasPaidAccess,
  lookupKeyFor,
  PRICE_LOOKUP_KEYS,
  type BillingSummary,
  type PaidPlan,
  type PriceLookupKey,
} from '@narua/shared';
import type Stripe from 'stripe';
import { billingEnabled, type Env } from '../../config/env';
import type { ActionLog } from '../../lib/actionLog';
import type { Logger } from '../../logger';
import { HttpError } from '../../middleware/errors';
import { validate } from '../../middleware/validate';
import type { Notifier } from '../notifications/notifier';
import type { User, UsersRepository } from '../users/users.repository';
import type { TrialsRepository } from '../trial/trial.repository';
import type { BillingRepository, Subscription } from './billing.repository';
import { billingMessages } from './billing.emails';
import { idOf, type BillingGateway } from './stripe.gateway';

interface BillingServiceDeps {
  env: Env;
  logger: Logger;
  gateway: BillingGateway | null;
  billing: BillingRepository;
  trials: TrialsRepository;
  users: UsersRepository;
  notify: Notifier;
  /** The activity log (optional; tests leave it out). */
  log?: ActionLog;
}

const PAYMENT_LINK_ENV = {
  pro_monthly: 'STRIPE_LINK_PRO_MONTHLY',
  pro_yearly: 'STRIPE_LINK_PRO_YEARLY',
  enterprise_monthly: 'STRIPE_LINK_ENTERPRISE_MONTHLY',
  enterprise_yearly: 'STRIPE_LINK_ENTERPRISE_YEARLY',
} as const satisfies Record<PriceLookupKey, keyof Env>;

function planFromLookupKey(key: string | null) {
  return key && key in PRICE_LOOKUP_KEYS ? PRICE_LOOKUP_KEYS[key as PriceLookupKey] : null;
}

const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(
    cents / 100,
  );

export function createBillingService({
  env,
  logger,
  gateway,
  billing,
  trials,
  users,
  notify,
  log,
}: BillingServiceDeps) {
  const enabled = billingEnabled(env) && gateway !== null;
  const dashboardUrl = `${env.APP_URL}/dashboard`;

  function requireGateway(): BillingGateway {
    if (!enabled || !gateway) throw new HttpError(503, 'Billing is not available right now.');
    return gateway;
  }

  /** The subscription that currently matters for this user (one with access wins). */
  async function currentSubscription(userId: string): Promise<Subscription | null> {
    const rows = await billing.listForUser(userId);
    return rows.find((s) => hasPaidAccess(s)) ?? rows[0] ?? null;
  }

  /**
   * Re-reads a subscription from Stripe and saves it locally.
   * Returns the row before and after, so callers can react to changes (e.g. cancellation).
   */
  async function sync(stripeSubscriptionId: string, userId: string) {
    const snapshot = await requireGateway().getSubscription(stripeSubscriptionId);
    const plan = planFromLookupKey(snapshot.lookupKey);
    if (!plan) {
      logger.error({ stripeSubscriptionId, lookupKey: snapshot.lookupKey }, 'Unknown price');
      await notify.owner(
        billingMessages.owner.unknownPrice(stripeSubscriptionId, snapshot.lookupKey),
      );
      return null;
    }
    const before = await billing.findByStripeId(stripeSubscriptionId);
    const after = await billing.upsert({
      userId,
      stripeSubscriptionId,
      stripeCustomerId: snapshot.customerId,
      plan: plan.plan,
      interval: plan.interval,
      status: snapshot.status,
      cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
      currentPeriodEnd: snapshot.currentPeriodEnd,
      trialEnd: snapshot.trialEnd,
      amountCents: snapshot.amountCents,
      currency: snapshot.currency,
    });
    return { before, after };
  }

  /** True if the user is paying and the subscription will renew (blocks account deletion). */
  async function hasRenewingSubscription(userId: string): Promise<boolean> {
    const sub = await currentSubscription(userId);
    return Boolean(sub && hasPaidAccess(sub) && !sub.cancelAtPeriodEnd);
  }

  const ctx = (s: Subscription) => ({
    plan: s.plan,
    interval: s.interval,
    periodEnd: s.currentPeriodEnd,
    dashboardUrl,
  });

  // ---- Webhook handlers -------------------------------------------------------------------

  async function onCheckoutCompleted(session: Stripe.Checkout.Session) {
    if (session.mode !== 'subscription') return;
    const subscriptionId = idOf(session.subscription);
    const customerId = idOf(session.customer);
    if (!subscriptionId || !customerId) return;

    // Our checkout links carry the user's ID. Fall back to the email typed at checkout.
    const email = session.customer_details?.email?.toLowerCase() ?? null;
    let user = session.client_reference_id
      ? await users.findById(session.client_reference_id)
      : null;
    if (!user && email) user = await users.findByEmail(email);
    if (!user) {
      logger.warn({ sessionId: session.id }, 'Checkout could not be matched to a user');
      await notify.owner(billingMessages.owner.unmatchedPayment(email, session.id));
      return;
    }

    await users.setStripeCustomerId(user.id, customerId);
    const result = await sync(subscriptionId, user.id);
    if (!result || result.before) return; // already announced (event delivered twice)

    // A checkout without a trial is paid on the spot; with a trial nothing is charged yet.
    if (session.payment_status === 'paid' && (session.amount_total ?? 0) > 0) {
      await billing.markFirstPaid(subscriptionId, new Date());
    }

    const s = result.after;
    await notify.user(
      user,
      s.status === 'trialing' && s.trialEnd
        ? billingMessages.trialStarted(ctx(s), s.trialEnd)
        : billingMessages.activated(ctx(s)),
    );
    await notify.owner(billingMessages.owner.newSubscriber(user.email, s.plan, s.interval));
    await replaceOlderSubscriptions(user, subscriptionId, customerId);
  }

  /**
   * One live subscription per customer: when a new one starts, any older live one for the same
   * person is cancelled right away (for example a duplicate checkout). A failure is logged and
   * the owner is told, but never fails the webhook: the new subscription is already saved.
   */
  async function replaceOlderSubscriptions(user: User, keepId: string, customerId: string) {
    try {
      const gw = requireGateway();
      const open = await gw.listOpenSubscriptionIds({ customerId, email: user.email });
      for (const id of open.filter((other) => other !== keepId)) {
        await gw.cancelSubscriptionNow(id);
        await sync(id, user.id); // records it as cancelled (no "ended" email: it was replaced)
        logger.info(
          { userId: user.id, cancelled: id, kept: keepId },
          'Replaced older subscription',
        );
      }
    } catch (err) {
      logger.error({ err, userId: user.id }, 'Could not cancel an older subscription');
      await notify.owner(billingMessages.owner.duplicateNotCancelled(user.email));
    }
  }

  /** Emails the customer and the owner when a subscription was just cancelled or has ended. */
  async function announceChanges(user: User, before: Subscription, after: Subscription) {
    if (!before.cancelAtPeriodEnd && after.cancelAtPeriodEnd && after.status !== 'canceled') {
      await notify.user(user, billingMessages.cancellationScheduled(ctx(after)));
      await notify.owner(
        billingMessages.owner.cancellationScheduled(user.email, after.plan, after.currentPeriodEnd),
      );
    }
    if (before.status !== 'canceled' && after.status === 'canceled') {
      await notify.user(user, billingMessages.ended(ctx(after)));
      await notify.owner(billingMessages.owner.ended(user.email, after.plan));
    }
  }

  async function onSubscriptionChanged(sub: Stripe.Subscription) {
    // Find the owner: an existing row, or the user who has this Stripe customer.
    const existing = await billing.findByStripeId(sub.id);
    const customerId = idOf(sub.customer);
    const user = existing
      ? await users.findById(existing.userId)
      : customerId
        ? await users.findByStripeCustomerId(customerId)
        : null;
    // Not linked yet: checkout.session.completed will create the row.
    if (!user) return;

    const result = await sync(sub.id, user.id);
    if (!result?.before) return;
    await announceChanges(user, result.before, result.after);
  }

  /** The subscription row + user an invoice belongs to, or null if we don't know it. */
  async function invoiceOwner(invoice: Stripe.Invoice) {
    const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
    const sub = subscriptionId ? await billing.findByStripeId(subscriptionId) : null;
    const user = sub ? await users.findById(sub.userId) : null;
    return sub && user && subscriptionId ? { sub, user, subscriptionId } : null;
  }

  async function onInvoicePaid(invoice: Stripe.Invoice) {
    if (invoice.amount_paid <= 0) return; // e.g. the $0 invoice when a trial starts
    const owner = await invoiceOwner(invoice);
    // Unknown yet: checkout.session.completed records the first payment in that case.
    if (owner) await billing.markFirstPaid(owner.subscriptionId, new Date());
  }

  async function onTrialWillEnd(stripeSub: Stripe.Subscription) {
    const sub = await billing.findByStripeId(stripeSub.id);
    const user = sub ? await users.findById(sub.userId) : null;
    if (!sub || !user || !stripeSub.trial_end) return;
    await notify.user(
      user,
      billingMessages.trialEndingSoon(ctx(sub), new Date(stripeSub.trial_end * 1000)),
    );
  }

  async function onPaymentFailed(invoice: Stripe.Invoice) {
    const owner = await invoiceOwner(invoice);
    if (!owner) return;
    const { sub, user, subscriptionId } = owner;

    // Refresh status (it becomes past_due). Customers who paid before keep access while
    // Stripe retries; if the very first charge (end of trial) fails, access stops now.
    await sync(subscriptionId, user.id);

    const amount = money(invoice.amount_due, invoice.currency);
    const nextAttempt = invoice.next_payment_attempt
      ? new Date(invoice.next_payment_attempt * 1000)
      : null;
    const afterTrial = sub.firstPaidAt === null;
    await notify.user(
      user,
      afterTrial
        ? billingMessages.trialPaymentFailed(ctx(sub))
        : billingMessages.paymentFailed(ctx(sub), nextAttempt),
      {
        body: afterTrial
          ? billingMessages.trialPaymentFailedText(sub.plan, dashboardUrl)
          : billingMessages.paymentFailedText(sub.plan, dashboardUrl),
        purpose: 'payment_failed_user',
      },
    );
    await notify.owner(billingMessages.owner.paymentFailed(user.email, sub.plan, amount), {
      body: billingMessages.owner.paymentFailedText(user.email, sub.plan, amount),
      purpose: 'payment_failed_owner',
    });
  }

  // ---- Public API -------------------------------------------------------------------------

  return {
    enabled,
    hasRenewingSubscription,

    async summary(user: User): Promise<BillingSummary> {
      const sub = await currentSubscription(user.id);
      const trial = await trials.find(user.id);
      const trialActive = Boolean(trial && !trial.cancelledAt && trial.endsAt > new Date());
      const common = {
        billingEnabled: enabled,
        trialUsed: trial !== null,
        trialEndsAt: null,
        amountCents: null,
        currency: null,
        paidSoFar: false,
      };
      if (sub && hasPaidAccess(sub)) {
        return {
          ...common,
          plan: sub.plan,
          interval: sub.interval,
          status: sub.status,
          hasAccess: true,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
          paymentFailed: sub.status === 'past_due',
          trialEndsAt: sub.status === 'trialing' ? (sub.trialEnd?.toISOString() ?? null) : null,
          freeTrial: null,
          deactivateAt: null,
          trialEligible: false,
          amountCents: sub.amountCents,
          currency: sub.currency,
          paidSoFar: sub.firstPaidAt !== null,
        };
      }
      if (trial && trialActive) {
        // The in-app free trial: full Pro access until it ends, no card involved.
        return {
          ...common,
          plan: 'pro',
          interval: null,
          status: 'free_trial',
          hasAccess: true,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: trial.endsAt.toISOString(),
          paymentFailed: false,
          freeTrial: {
            startedAt: trial.startedAt.toISOString(),
            endsAt: trial.endsAt.toISOString(),
          },
          deactivateAt: null,
          trialEligible: false,
        };
      }
      return {
        ...common,
        plan: 'starter',
        interval: null,
        status: sub?.status ?? null,
        hasAccess: false,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: null,
        paymentFailed: false,
        freeTrial: null,
        // Only accounts that used the trial and never subscribed are on the deactivation clock.
        deactivateAt: trial && !sub ? trial.deactivateAt.toISOString() : null,
        // One free trial per account: not after using one, and not after any subscription.
        trialEligible: !trial && !sub,
      };
    },

    /** The Stripe Payment Link for a plan, tagged with the user so the webhook can match it. */
    async checkoutUrl(user: User, input: unknown): Promise<string> {
      requireGateway();
      const { plan, interval } = validate(checkoutSchema, input);
      if (await hasRenewingSubscription(user.id)) {
        throw new HttpError(
          409,
          'You already have an active plan. Use “Manage billing” to change it.',
        );
      }
      const key = lookupKeyFor(plan as PaidPlan, interval);
      const link = env[PAYMENT_LINK_ENV[key]];
      if (!link) throw new HttpError(503, 'This plan is not available yet.');

      const url = new URL(link);
      url.searchParams.set('client_reference_id', user.id);
      url.searchParams.set('prefilled_email', user.email);
      return url.toString();
    },

    /**
     * Cancels the user's subscription at the end of the paid period (or at the end of the trial,
     * with nothing charged). Access continues until then.
     */
    async cancelSubscription(user: User): Promise<void> {
      const gw = requireGateway();
      const sub = await currentSubscription(user.id);
      if (!sub || !hasPaidAccess(sub)) throw new HttpError(400, 'You have no active subscription.');
      if (sub.cancelAtPeriodEnd)
        throw new HttpError(409, 'This subscription is already cancelled.');
      await gw.cancelSubscription(sub.stripeSubscriptionId);
      // Re-read now so the page is right immediately; the webhook that follows changes nothing.
      const result = await sync(sub.stripeSubscriptionId, user.id);
      if (result) await announceChanges(user, result.before ?? sub, result.after);
    },

    /** Stripe's hosted page for changing card, plan, or cancelling. */
    async portalUrl(user: User): Promise<string> {
      const gw = requireGateway();
      if (!user.stripeCustomerId) {
        throw new HttpError(400, 'There is no billing account yet. Choose a plan first.');
      }
      return gw.createPortalSession(user.stripeCustomerId, dashboardUrl);
    },

    /**
     * Verifies and handles one Stripe webhook. Each event is handled at most once; if handling
     * throws, it is not marked done, so Stripe's automatic retry will try again.
     */
    async handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<void> {
      const gw = requireGateway();
      let event: Stripe.Event;
      try {
        event = gw.parseWebhook(rawBody, signature ?? '');
      } catch {
        throw new HttpError(400, 'Invalid signature.');
      }
      if (await billing.isEventProcessed(event.id)) {
        log?.log('info', 'stripe', 'webhook duplicate (already handled)', {
          type: event.type,
          id: event.id,
        });
        return;
      }

      switch (event.type) {
        case 'checkout.session.completed':
          await onCheckoutCompleted(event.data.object);
          break;
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted':
          await onSubscriptionChanged(event.data.object);
          break;
        case 'invoice.payment_failed':
          await onPaymentFailed(event.data.object);
          break;
        case 'invoice.paid':
          await onInvoicePaid(event.data.object);
          break;
        case 'customer.subscription.trial_will_end':
          await onTrialWillEnd(event.data.object);
          break;
        default:
          logger.debug({ type: event.type }, 'Ignored Stripe event');
      }
      await billing.markEventProcessed(event.id, event.type);
      log?.log('info', 'stripe', 'webhook handled', { type: event.type, id: event.id });
    },
  };
}

export type BillingService = ReturnType<typeof createBillingService>;
