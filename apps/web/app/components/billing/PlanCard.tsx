import {
  PAID_PLANS,
  PLAN_NAMES,
  TRIAL_DAYS,
  yearlyPrice,
  type BillingInterval,
  type BillingSummary,
  type PaidPlan,
} from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button } from '~/components/ui/Button/Button';
import { TrialDialog } from '~/components/billing/TrialDialog';
import { Card } from '~/components/ui/Card/Card';
import { pricingTiers } from '~/content/pricing';
import { ApiError } from '~/lib/api';
import { openBillingPortal, startCheckout } from '~/lib/billing';
import { formatPrice } from '~/lib/format';
import styles from './PlanCard.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

function priceOf(plan: (typeof PAID_PLANS)[number], interval: BillingInterval) {
  const monthly = pricingTiers.find((t) => t.id === plan)?.monthlyPrice ?? 0;
  return `${formatPrice(interval === 'year' ? yearlyPrice(monthly) : monthly)}/${interval}`;
}

interface PlanOption {
  key: string;
  name: string;
  plan: PaidPlan;
  interval: BillingInterval;
  /** The Free card: opens the dialog that starts the in-app 7-day trial (no Stripe, no card). */
  freeTrial?: boolean;
  /** Pro cards get a soft peach tint so they stand out from the other light cards. */
  highlighted?: boolean;
}

const PLAN_OPTIONS: PlanOption[] = [
  { key: 'free', name: 'Free', plan: 'pro', interval: 'month', freeTrial: true },
  { key: 'pro-month', name: 'Pro Monthly', plan: 'pro', interval: 'month', highlighted: true },
  { key: 'pro-year', name: 'Pro Yearly', plan: 'pro', interval: 'year', highlighted: true },
  { key: 'enterprise-month', name: 'Enterprise Monthly', plan: 'enterprise', interval: 'month' },
  { key: 'enterprise-year', name: 'Enterprise Yearly', plan: 'enterprise', interval: 'year' },
];

/** Shown to users without a paid plan or trial: the only thing on their dashboard. */
export function ChoosePlan({
  summary,
  onTrialStarted,
}: {
  summary: BillingSummary;
  /** Called after the free trial was confirmed and started. */
  onTrialStarted: () => void;
}) {
  const [trialOpen, setTrialOpen] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');

  /** Goes to the plan's Stripe Payment Link; Stripe sends the customer back afterwards. */
  async function choose(option: PlanOption) {
    if (option.freeTrial) return setTrialOpen(true);
    setCheckoutError('');
    setStarting(option.key);
    try {
      await startCheckout(option.plan, option.interval);
    } catch (e) {
      setCheckoutError(e instanceof ApiError ? e.message : 'Could not start checkout.');
      setStarting(null);
    }
  }

  return (
    <Card
      title="Choose a plan"
      description="Start a plan to send design requests and follow every task's progress here."
    >
      <div className={styles.plans}>
        {PLAN_OPTIONS.filter((option) => !option.freeTrial || summary.trialEligible).map(
          (option) => {
            const { plan, interval, freeTrial } = option;
            const tier = pricingTiers.find((t) => t.id === (freeTrial ? 'starter' : plan));
            const trial = plan === 'pro' && summary.trialEligible;
            return (
              <div
                key={option.key}
                className={`${styles.plan} ${option.highlighted ? styles.pro : ''} ${freeTrial ? styles.free : ''}`}
              >
                <p className={styles.planName}>{option.name}</p>
                <p className={styles.price}>{freeTrial ? '$0' : priceOf(plan, interval)}</p>
                {freeTrial && (
                  <p className={styles.muted}>
                    {TRIAL_DAYS} days of full Pro access. No card needed. Cancel any time.
                  </p>
                )}
                {interval === 'year' && <p className={styles.muted}>Save 10% vs. monthly.</p>}
                {!freeTrial && trial && (
                  <p className={styles.muted}>
                    {TRIAL_DAYS} days free, then {priceOf(plan, interval)}. Cancel any time before.
                  </p>
                )}
                <ul className={styles.features}>
                  {tier?.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                {
                  <Button
                    size="sm"
                    fullWidth
                    disabled={starting !== null}
                    onClick={() => void choose(option)}
                  >
                    {starting === option.key
                      ? 'Opening Stripe…'
                      : freeTrial
                        ? `Start ${TRIAL_DAYS}-day free trial`
                        : `Subscribe to ${option.name}`}
                  </Button>
                }
              </div>
            );
          },
        )}
      </div>
      {!summary.billingEnabled && <p className={styles.muted}>Paid plans are coming soon.</p>}
      {checkoutError && <Alert variant="error">{checkoutError}</Alert>}
      <TrialDialog
        open={trialOpen}
        onClose={() => setTrialOpen(false)}
        onStarted={() => {
          setTrialOpen(false);
          onTrialStarted();
        }}
      />
      <p className={styles.small}>
        Payments are handled securely by Stripe. See full details on the{' '}
        <a href="/#pricing">pricing page</a>.
      </p>
    </Card>
  );
}

/** A paid plan's details and the Manage billing button. Shown inside the dashboard's subscription panel. */
export function PlanDetails({ summary }: { summary: BillingSummary }) {
  const [portalError, setPortalError] = useState('');
  const [opening, setOpening] = useState(false);

  async function manage() {
    setPortalError('');
    setOpening(true);
    try {
      await openBillingPortal();
    } catch (e) {
      setPortalError(e instanceof ApiError ? e.message : 'Could not open billing.');
      setOpening(false);
    }
  }

  const paidPlan = summary.plan === 'starter' ? null : summary.plan;
  const periodEnd = summary.currentPeriodEnd
    ? dateFormat.format(new Date(summary.currentPeriodEnd))
    : '';

  return (
    <>
      <p className={styles.plan}>
        {PLAN_NAMES[summary.plan]}{' '}
        <span className={styles.interval}>
          ·{' '}
          {summary.trialEndsAt ? 'Free trial' : summary.interval === 'year' ? 'Yearly' : 'Monthly'}
        </span>
      </p>
      {summary.paymentFailed && (
        <Alert variant="error">
          Your last payment failed. Your access continues while we retry. Please update your payment
          method.
        </Alert>
      )}
      <p className={styles.muted}>
        {summary.trialEndsAt && paidPlan && summary.interval
          ? summary.cancelAtPeriodEnd
            ? `Trial cancelled. You have access until ${dateFormat.format(new Date(summary.trialEndsAt))}, and won't be charged.`
            : `Your free trial ends on ${dateFormat.format(new Date(summary.trialEndsAt))}. Then ${priceOf(paidPlan, summary.interval)}, unless you cancel before.`
          : summary.cancelAtPeriodEnd
            ? `Cancelled. You have full access until ${periodEnd}.`
            : `Renews on ${periodEnd}.`}
      </p>
      {portalError && <Alert variant="error">{portalError}</Alert>}
      <div className={styles.actions}>
        <Button size="sm" onClick={() => void manage()} disabled={opening}>
          {opening
            ? 'Opening…'
            : summary.paymentFailed
              ? 'Update payment method'
              : 'Manage billing'}
        </Button>
      </div>
    </>
  );
}
