import { PLAN_NAMES, TRIAL_DAYS, type PaidPlan } from '@narua/shared';
import { renderEmail } from '../../lib/emailTemplate';

const date = (d: Date) =>
  d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
const planLabel = (plan: PaidPlan, interval: 'month' | 'year') =>
  `${PLAN_NAMES[plan]} (${interval === 'month' ? 'monthly' : 'yearly'})`;

interface Ctx {
  plan: PaidPlan;
  interval: 'month' | 'year';
  periodEnd: Date;
  dashboardUrl: string;
}

/** Every billing email and text in one place, so wording is easy to review and change. */
export const billingMessages = {
  activated: ({ plan, interval, dashboardUrl }: Ctx) => ({
    subject: `Your Narua ${PLAN_NAMES[plan]} plan is active`,
    ...renderEmail({
      heading: `Welcome to ${PLAN_NAMES[plan]}!`,
      paragraphs: [
        `Your ${planLabel(plan, interval)} subscription is active. Stripe will email your receipt separately.`,
        'You can now start sending design requests. Your dashboard shows the progress of every task.',
      ],
      button: { label: 'Go to your dashboard', url: dashboardUrl },
    }),
  }),

  trialStarted: ({ plan, dashboardUrl }: Ctx, trialEnd: Date) => ({
    subject: `Your ${TRIAL_DAYS}-day Narua ${PLAN_NAMES[plan]} trial has started`,
    ...renderEmail({
      heading: 'Your free trial has started',
      paragraphs: [
        `You have full ${PLAN_NAMES[plan]} access until ${date(trialEnd)}. Nothing is charged before then.`,
        "If you don't want to continue, cancel any time before that date from your dashboard (Manage billing) and you won't be charged.",
      ],
      button: { label: 'Go to your dashboard', url: dashboardUrl },
    }),
  }),

  trialEndingSoon: ({ plan, interval, dashboardUrl }: Ctx, trialEnd: Date) => ({
    subject: `Your Narua trial ends on ${date(trialEnd)}`,
    ...renderEmail({
      heading: 'Your free trial ends soon',
      paragraphs: [
        `Your ${PLAN_NAMES[plan]} trial ends on ${date(trialEnd)}. Your card will then be charged for ${planLabel(plan, interval)} and your access continues.`,
        'Not continuing? Cancel before that date from your dashboard (Manage billing) and you will not be charged.',
      ],
      button: { label: 'Manage billing', url: dashboardUrl },
    }),
  }),

  trialPaymentFailed: ({ plan, dashboardUrl }: Ctx) => ({
    subject: 'Your Narua trial has ended: payment failed',
    ...renderEmail({
      heading: 'We could not start your subscription',
      paragraphs: [
        `Your free trial has ended, but the first payment for ${PLAN_NAMES[plan]} failed, so access is paused.`,
        'Update your payment method to continue right where you left off.',
      ],
      button: { label: 'Update payment method', url: dashboardUrl },
    }),
  }),

  trialPaymentFailedText: (plan: PaidPlan, dashboardUrl: string) =>
    `Narua: your trial ended and the first ${PLAN_NAMES[plan]} payment failed, so access is paused. Update your card: ${dashboardUrl}`,

  cancellationScheduled: ({ plan, periodEnd, dashboardUrl }: Ctx) => ({
    subject: 'Your Narua subscription will end',
    ...renderEmail({
      heading: 'Subscription cancelled',
      paragraphs: [
        `Your ${PLAN_NAMES[plan]} plan will not renew. You keep full access until ${date(periodEnd)}.`,
        'Changed your mind? You can resume any time before then from your dashboard.',
      ],
      button: { label: 'Manage billing', url: dashboardUrl },
    }),
  }),

  ended: ({ plan, dashboardUrl }: Ctx) => ({
    subject: 'Your Narua subscription has ended',
    ...renderEmail({
      heading: 'Subscription ended',
      paragraphs: [
        `Your ${PLAN_NAMES[plan]} plan has ended and your account is back on the free Starter plan.`,
        "Thank you for working with us. You're welcome back any time.",
      ],
      button: { label: 'See plans', url: dashboardUrl },
    }),
  }),

  paymentFailed: ({ plan, dashboardUrl }: Ctx, nextAttempt: Date | null) => ({
    subject: 'Action needed: your Narua payment failed',
    ...renderEmail({
      heading: 'Your payment failed',
      paragraphs: [
        `We couldn't collect the payment for your ${PLAN_NAMES[plan]} plan. Your access continues for now.`,
        nextAttempt
          ? `We'll try again on ${date(nextAttempt)}. To avoid interruption, please update your payment method.`
          : 'Please update your payment method to avoid interruption.',
      ],
      button: { label: 'Update payment method', url: dashboardUrl },
    }),
  }),

  paymentFailedText: (plan: PaidPlan, dashboardUrl: string) =>
    `Narua: your ${PLAN_NAMES[plan]} payment failed. Access continues while we retry. Update your card: ${dashboardUrl}`,

  owner: {
    newSubscriber: (email: string, plan: PaidPlan, interval: 'month' | 'year') => ({
      subject: `New subscriber: ${email} (${planLabel(plan, interval)})`,
      ...renderEmail({
        heading: 'New subscriber',
        paragraphs: [`${email} subscribed to ${planLabel(plan, interval)}.`],
      }),
    }),
    cancellationScheduled: (email: string, plan: PaidPlan, periodEnd: Date) => ({
      subject: `Cancellation: ${email} (${PLAN_NAMES[plan]})`,
      ...renderEmail({
        heading: 'Subscription cancelled',
        paragraphs: [`${email} cancelled ${PLAN_NAMES[plan]}. Access ends ${date(periodEnd)}.`],
      }),
    }),
    ended: (email: string, plan: PaidPlan) => ({
      subject: `Subscription ended: ${email} (${PLAN_NAMES[plan]})`,
      ...renderEmail({
        heading: 'Subscription ended',
        paragraphs: [`${email}'s ${PLAN_NAMES[plan]} subscription has ended.`],
      }),
    }),
    paymentFailed: (email: string, plan: PaidPlan, amount: string) => ({
      subject: `Payment failed: ${email} (${PLAN_NAMES[plan]}, ${amount})`,
      ...renderEmail({
        heading: 'Payment failed',
        paragraphs: [
          `A ${amount} payment from ${email} for ${PLAN_NAMES[plan]} failed. Stripe will retry automatically; their access continues.`,
        ],
      }),
    }),
    paymentFailedText: (email: string, plan: PaidPlan, amount: string) =>
      `Narua: payment failed for ${email} (${PLAN_NAMES[plan]}, ${amount}). Stripe is retrying.`,
    unmatchedPayment: (email: string | null, sessionId: string) => ({
      subject: 'Payment received that could not be matched to an account',
      ...renderEmail({
        heading: 'Unmatched payment',
        paragraphs: [
          `A subscription checkout (${sessionId}) completed${email ? ` by ${email}` : ''}, but no Narua account matches it.`,
          'Find it in the Stripe dashboard and contact the customer.',
        ],
      }),
    }),
    duplicateNotCancelled: (email: string) => ({
      subject: 'Could not cancel a duplicate subscription',
      ...renderEmail({
        heading: 'Duplicate subscription',
        paragraphs: [
          `${email} started a new subscription, but an older one could not be cancelled automatically.`,
          'Open the customer in the Stripe dashboard and cancel the older subscription so they are not billed twice.',
        ],
      }),
    }),
    unknownPrice: (subscriptionId: string, lookupKey: string | null) => ({
      subject: 'Stripe price is missing its lookup key',
      ...renderEmail({
        heading: 'Unknown Stripe price',
        paragraphs: [
          `Subscription ${subscriptionId} uses a price with lookup key "${lookupKey ?? '(none)'}".`,
          'Set the price lookup key to one of: pro_monthly, pro_yearly, enterprise_monthly, enterprise_yearly.',
        ],
      }),
    }),
    smsBudgetReached: (max: number) => ({
      subject: 'Monthly SMS budget reached',
      ...renderEmail({
        heading: 'SMS budget reached',
        paragraphs: [
          `${max} texts have been sent this month, which is the limit set by SMS_MONTHLY_BUDGET_USD.`,
          'Further texts are skipped until next month. Emails are still being sent.',
        ],
      }),
    }),
  },
};
