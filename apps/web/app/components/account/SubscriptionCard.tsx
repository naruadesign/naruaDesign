import { PLAN_NAMES, TRIAL_DAYS, type BillingSummary } from '@narua/shared';
import { useState } from 'react';
import { Alert } from '~/components/ui/Alert/Alert';
import { Button, ButtonLink } from '~/components/ui/Button/Button';
import { Card } from '~/components/ui/Card/Card';
import { Loading } from '~/components/ui/Loading/Loading';
import { api, ApiError } from '~/lib/api';
import { useBillingSummary } from '~/lib/billing';
import styles from './account.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

function money(cents: number, currency: string | null) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: (currency ?? 'usd').toUpperCase(),
  }).format(cents / 100);
}

function statusLabel(s: BillingSummary) {
  if (s.cancelAtPeriodEnd) return 'Cancelled';
  if (s.paymentFailed) return 'Payment failed, retrying';
  if (s.freeTrial || s.trialEndsAt) return 'Free trial';
  return 'Active';
}

/** Account settings: the current subscription, what it costs, when it ends, and how to cancel. */
export function SubscriptionCard() {
  const { summary, error, reload } = useBillingSummary();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [cancelError, setCancelError] = useState('');

  async function cancel() {
    setCancelError('');
    setPending(true);
    try {
      await api.post(summary?.freeTrial ? '/trial/cancel' : '/billing/cancel');
      setConfirming(false);
      await reload();
    } catch (e) {
      setCancelError(e instanceof ApiError ? e.message : 'Could not cancel. Please try again.');
    } finally {
      setPending(false);
    }
  }

  if (error) {
    return (
      <Card title="Subscription">
        <Alert variant="error">{error}</Alert>
      </Card>
    );
  }
  if (!summary) {
    return (
      <Card title="Subscription">
        <Loading />
      </Card>
    );
  }
  if (!summary.hasAccess) {
    return (
      <Card title="Subscription" description="You don't have an active subscription.">
        <div className={styles.actions}>
          <ButtonLink href="/dashboard" size="sm">
            See plans
          </ButtonLink>
        </div>
      </Card>
    );
  }

  const endDate = dateFormat.format(
    new Date(summary.trialEndsAt ?? summary.currentPeriodEnd ?? ''),
  );
  const period = summary.interval === 'year' ? 'year' : 'month';
  const price = summary.amountCents === null ? null : money(summary.amountCents, summary.currency);
  const endLabel = summary.cancelAtPeriodEnd
    ? 'Access ends on'
    : summary.freeTrial || summary.trialEndsAt
      ? 'Free trial ends on'
      : 'Current period ends on';

  return (
    <Card title="Subscription" description="Your current plan and billing.">
      <dl className={styles.details}>
        <dt>Plan</dt>
        <dd>
          {summary.freeTrial
            ? 'Free trial (Pro access)'
            : `${PLAN_NAMES[summary.plan]} · ${summary.interval === 'year' ? 'Yearly' : 'Monthly'}`}
        </dd>
        <dt>Status</dt>
        <dd>{statusLabel(summary)}</dd>
        <dt>Amount paid</dt>
        <dd>
          {summary.freeTrial
            ? `${money(0, 'usd')}, no card needed`
            : summary.paidSoFar && price
              ? `${price} per ${period}`
              : `${money(0, summary.currency)} so far (${TRIAL_DAYS}-day free trial)${price ? `, then ${price} per ${period}` : ''}`}
        </dd>
        <dt>{endLabel}</dt>
        <dd>{endDate}</dd>
      </dl>

      {summary.cancelAtPeriodEnd ? (
        <Alert variant="info">
          Your subscription is cancelled and won&apos;t renew. You keep full access until {endDate}.
        </Alert>
      ) : confirming ? (
        <div className={styles.form}>
          <Alert variant="error">
            {summary.freeTrial
              ? 'End your free trial now? You will lose access straight away. Your tasks stay saved.'
              : summary.trialEndsAt
                ? `Cancel your free trial? You won't be charged and keep access until ${endDate}.`
                : `Cancel your subscription? It won't renew, and you keep full access until ${endDate}.`}
          </Alert>
          {cancelError && <Alert variant="error">{cancelError}</Alert>}
          <div className={styles.actions}>
            <Button variant="danger" onClick={() => void cancel()} disabled={pending}>
              {pending
                ? 'Cancelling…'
                : summary.freeTrial
                  ? 'Yes, end my trial'
                  : 'Yes, cancel subscription'}
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={pending}>
              Keep my subscription
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.actions}>
          <Button variant="danger" size="sm" onClick={() => setConfirming(true)}>
            {summary.freeTrial ? 'End free trial' : 'Cancel subscription'}
          </Button>
        </div>
      )}
    </Card>
  );
}
