import { z } from 'zod';
import type { BillingInterval } from './pricing';

export const PAID_PLANS = ['pro', 'enterprise'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];
export type PlanId = 'starter' | PaidPlan;

export const PLAN_NAMES: Record<PlanId, string> = {
  starter: 'Starter',
  pro: 'Pro',
  enterprise: 'Enterprise',
};

/**
 * Each Stripe Price gets one of these "lookup keys" in the Stripe dashboard.
 * That's how a payment is matched to a plan without hard-coding Stripe IDs.
 */
export const PRICE_LOOKUP_KEYS = {
  pro_monthly: { plan: 'pro', interval: 'month' },
  pro_yearly: { plan: 'pro', interval: 'year' },
  enterprise_monthly: { plan: 'enterprise', interval: 'month' },
  enterprise_yearly: { plan: 'enterprise', interval: 'year' },
} as const satisfies Record<string, { plan: PaidPlan; interval: BillingInterval }>;

export type PriceLookupKey = keyof typeof PRICE_LOOKUP_KEYS;

export function lookupKeyFor(plan: PaidPlan, interval: BillingInterval): PriceLookupKey {
  return `${plan}_${interval === 'month' ? 'monthly' : 'yearly'}`;
}

/** Length of the Pro free trial (configured on the Stripe Payment Link; shown in the UI). */
export const TRIAL_DAYS = 7;

/** An account that used its free trial and never subscribed is deactivated this long after it. */
export const DEACTIVATION_MONTHS = 3;

export interface AccessCheck {
  status: string;
  currentPeriodEnd: Date;
  /** When the customer first actually paid (null while only trialing). */
  firstPaidAt: Date | null;
}

/**
 * Who can use paid features:
 * - active: paying customer (also after cancelling, until the period ends)
 * - trialing: in the free trial
 * - past_due: a renewal failed and Stripe is retrying. Access continues ONLY for customers
 *   who have paid before. If the first charge after a trial fails, access stops at once.
 */
export function hasPaidAccess(sub: AccessCheck, now = new Date()): boolean {
  if (sub.currentPeriodEnd <= now) return false;
  if (sub.status === 'active' || sub.status === 'trialing') return true;
  return sub.status === 'past_due' && sub.firstPaidAt !== null;
}

export const checkoutSchema = z.object({
  plan: z.enum(PAID_PLANS),
  interval: z.enum(['month', 'year']),
});

/** What the dashboard shows about the user's plan. */
export interface BillingSummary {
  plan: PlanId;
  interval: BillingInterval | null;
  /** Stripe status, or null on the free plan. */
  status: string | null;
  /** True while the user can use paid features. */
  hasAccess: boolean;
  /** Cancelled, but still active until currentPeriodEnd. */
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  /** Last renewal failed; Stripe is retrying. Access continues. */
  paymentFailed: boolean;
  /** Set while in the free trial: when it ends (and the first charge happens). */
  trialEndsAt: string | null;
  /** The in-app 7-day free trial, while it is running (null otherwise). */
  freeTrial: { startedAt: string; endsAt: string } | null;
  /** True once the account has started a free trial (running, cancelled or finished). */
  trialUsed: boolean;
  /**
   * Set when the trial is over and the account never subscribed: the moment it will be
   * deactivated unless a paid plan is chosen. Null otherwise.
   */
  deactivateAt: string | null;
  /** True if this account can still start a free trial (never used one, never subscribed). */
  trialEligible: boolean;
  /** What the plan costs per billing period (cents) and its currency, e.g. "usd". */
  amountCents: number | null;
  currency: string | null;
  /** True once a real payment has gone through (false during a free trial). */
  paidSoFar: boolean;
  /** Whether billing is set up on the server (false in local dev without Stripe keys). */
  billingEnabled: boolean;
}
